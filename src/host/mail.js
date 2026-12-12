import { ImapFlow } from 'imapflow'
import nodemailer from 'nodemailer'
import { simpleParser } from 'mailparser'
import { htmlToText, sanitizeHtml } from './sanitize.js'
import {
  GmailError,
  listGmailFolders,
  listGmailMessages,
  readGmailMessage,
  sendGmailMessage,
  verifyGmail,
} from './gmail.js'

const CONNECT_TIMEOUT = 30_000
const MAX_MESSAGE_BYTES = 8 * 1024 * 1024
const MAX_TEXT = 400_000

function isGmail(account) {
  return account?.provider === 'gmail' || account?.oauth === 'google'
}

function requireAccessToken(auth) {
  if (typeof auth?.accessToken !== 'string' || !auth.accessToken) {
    throw new MailError('gmail_auth', 'Gmail 登录已失效，请删除该账户后重新用 Google 登录', 401)
  }
  return auth.accessToken
}

function gmailFailure(error) {
  if (error instanceof MailError) throw error
  if (error instanceof GmailError) throw new MailError(error.code, error.message, error.status)
  throw error
}

export class MailError extends Error {
  constructor(code, message, status = 502) {
    super(message)
    this.code = code
    this.status = status
  }
}

function fail(error, fallback) {
  if (error instanceof MailError) throw error
  const base = typeof error?.responseText === 'string' && error.responseText
    ? error.responseText.slice(0, 300)
    : typeof error?.message === 'string' ? error.message.slice(0, 300) : fallback
  const code = typeof error?.code === 'string' && error.code && !base.includes(error.code) ? ` (${error.code})` : ''
  throw new MailError('mail_failed', `${base || fallback}${code}`.slice(0, 360))
}

function addressList(list) {
  return Array.isArray(list)
    ? list.map((item) => ({ name: String(item?.name || ''), address: String(item?.address || '') })).filter((item) => item.address)
    : []
}

function clientOptions(account, auth) {
  return {
    host: account.imap.host,
    port: account.imap.port,
    secure: account.imap.secure,
    auth: typeof auth.accessToken === 'string'
      ? { user: account.username, accessToken: auth.accessToken }
      : { user: account.username, pass: auth.password },
    logger: false,
    socketTimeout: CONNECT_TIMEOUT,
    greetingTimeout: 15_000,
    tls: { rejectUnauthorized: account.rejectUnauthorized !== false },
  }
}

const RETRYABLE = new Set(['ETIMEDOUT', 'ECONNRESET', 'EPIPE', 'ECONNREFUSED', 'EAI_AGAIN'])

async function withClient(account, auth, fn) {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const client = new ImapFlow(clientOptions(account, auth))
    try {
      await client.connect()
      return await fn(client)
    } catch (error) {
      if (attempt === 0 && RETRYABLE.has(error?.code)) {
        await new Promise((resolve) => setTimeout(resolve, 1200))
        continue
      }
      fail(error, 'IMAP 连接失败')
    } finally {
      try { await client.logout() } catch {
        try { client.close() } catch {}
      }
    }
  }
  throw new MailError('mail_failed', 'IMAP 连接失败')
}

export async function testImap(account, auth) {
  if (isGmail(account)) {
    try {
      const profile = await verifyGmail(requireAccessToken(auth), account.email)
      return { folders: 0, api: true, email: profile.email }
    } catch (error) {
      gmailFailure(error)
    }
  }
  return withClient(account, auth, async (client) => {
    const folders = await client.list()
    return { folders: folders.length }
  })
}

export async function listFolders(account, auth) {
  if (isGmail(account)) {
    try {
      return await listGmailFolders(requireAccessToken(auth))
    } catch (error) {
      gmailFailure(error)
    }
  }
  return withClient(account, auth, async (client) => {
    const folders = await client.list()
    return folders
      .filter((folder) => folder.path)
      .map((folder) => ({
        path: folder.path,
        name: folder.name || folder.path,
        specialUse: folder.specialUse || null,
        subscribed: folder.subscribed !== false,
      }))
  })
}

export async function listMessages(account, auth, folder, { offset = 0, limit = 40 } = {}) {
  if (isGmail(account)) {
    try {
      return await listGmailMessages(requireAccessToken(auth), folder || 'INBOX', { offset, limit })
    } catch (error) {
      gmailFailure(error)
    }
  }
  const start = Math.max(0, Number(offset) || 0)
  const size = Math.min(60, Math.max(1, Number(limit) || 40))
  return withClient(account, auth, async (client) => {
    const mailbox = await client.mailboxOpen(folder || 'INBOX')
    const exists = mailbox.exists
    const end = Math.max(0, exists - start)
    if (end < 1) return { messages: [], total: exists, hasMore: false }
    const from = Math.max(1, end - size + 1)
    const messages = []
    for await (const message of client.fetch(`${from}:${end}`, {
      uid: true,
      envelope: true,
      flags: true,
      size: true,
      internalDate: true,
    })) {
      const envelope = message.envelope || {}
      messages.push({
        uid: message.uid,
        subject: envelope.subject || '(无主题)',
        from: addressList(envelope.from),
        date: (envelope.date || message.internalDate || new Date()).toISOString?.() || String(envelope.date || message.internalDate),
        seen: Boolean(message.flags && (message.flags.has ? message.flags.has('\\Seen') : [...message.flags].includes('\\Seen'))),
        size: message.size || 0,
        hasAttachments: false,
      })
    }
    messages.sort((a, b) => b.uid - a.uid)
    return { messages, total: exists, hasMore: from > 1 }
  })
}

export async function readMessage(account, auth, folder, uid) {
  if (isGmail(account)) {
    try {
      return await readGmailMessage(requireAccessToken(auth), folder || 'INBOX', uid)
    } catch (error) {
      gmailFailure(error)
    }
  }
  const id = Number(uid)
  if (!Number.isInteger(id) || id < 1) throw new MailError('bad_uid', '邮件编号不正确', 400)
  return withClient(account, auth, async (client) => {
    await client.mailboxOpen(folder || 'INBOX')
    const meta = await client.fetchOne(id, { size: true }, { uid: true })
    if (!meta) throw new MailError('not_found', '邮件不存在或已被删除', 404)
    if (meta.size > MAX_MESSAGE_BYTES) throw new MailError('too_large', '邮件超过 8 MB，插件暂不下载大邮件', 413)
    const full = await client.fetchOne(id, { source: true }, { uid: true })
    if (!full?.source) throw new MailError('not_found', '无法读取邮件内容', 404)
    const parsed = await simpleParser(full.source)
    const text = typeof parsed.text === 'string' ? parsed.text.slice(0, MAX_TEXT) : ''
    const html = sanitizeHtml(parsed.html)
    const attachments = (parsed.attachments || []).slice(0, 50).map((item) => ({
      filename: item.filename || '(未命名)',
      size: item.size || 0,
      contentType: item.contentType || 'application/octet-stream',
    }))
    return {
      uid: id,
      subject: parsed.subject || '(无主题)',
      from: addressList(parsed.from?.value),
      to: addressList(parsed.to?.value),
      cc: addressList(parsed.cc?.value),
      date: (parsed.date || new Date()).toISOString(),
      messageId: parsed.messageId || null,
      text: text || (html ? htmlToText(html) : ''),
      html,
      attachments,
    }
  })
}

function smtpTransport(account, auth) {
  return nodemailer.createTransport({
    host: account.smtp.host,
    port: account.smtp.port,
    secure: account.smtp.secure,
    requireTLS: !account.smtp.secure,
    auth: typeof auth.accessToken === 'string'
      ? { type: 'OAuth2', user: account.username, accessToken: auth.accessToken }
      : { user: account.username, pass: auth.password },
    connectionTimeout: 20_000,
    greetingTimeout: 15_000,
    socketTimeout: 30_000,
    tls: { rejectUnauthorized: account.rejectUnauthorized !== false },
  })
}

export async function verifySmtp(account, auth) {
  const transport = smtpTransport(account, auth)
  try {
    await transport.verify()
    return { ok: true }
  } catch (error) {
    fail(error, 'SMTP 连接或登录失败')
  } finally {
    transport.close()
  }
}

export async function verifyAccount(account, auth) {
  if (isGmail(account)) {
    try {
      const profile = await verifyGmail(requireAccessToken(auth), account.email)
      return { imap: true, smtp: true, api: true, email: profile.email, messagesTotal: profile.messagesTotal, errors: [] }
    } catch (error) {
      try {
        gmailFailure(error)
      } catch (mapped) {
        return { imap: false, smtp: false, api: false, errors: [{ part: 'gmail', message: mapped.message }] }
      }
    }
  }
  const result = { imap: false, smtp: false, errors: [] }
  try {
    await testImap(account, auth)
    result.imap = true
  } catch (error) {
    result.errors.push({ part: 'imap', message: error?.message || 'IMAP 连接失败' })
  }
  try {
    await verifySmtp(account, auth)
    result.smtp = true
  } catch (error) {
    result.errors.push({ part: 'smtp', message: error?.message || 'SMTP 连接失败' })
  }
  return result
}

export async function sendMessage(account, auth, { to, cc, subject, text, inReplyTo }) {
  if (isGmail(account)) {
    try {
      return await sendGmailMessage(requireAccessToken(auth), account.email, { to, cc, subject, text, inReplyTo })
    } catch (error) {
      gmailFailure(error)
    }
  }
  const transport = smtpTransport(account, auth)
  try {
    const info = await transport.sendMail({
      from: account.email,
      to,
      cc: cc || undefined,
      subject,
      text,
      inReplyTo: inReplyTo || undefined,
      references: inReplyTo ? [inReplyTo] : undefined,
    })
    return { messageId: info.messageId || null, accepted: info.accepted || [] }
  } catch (error) {
    fail(error, '发送失败：服务器未确认结果')
  } finally {
    transport.close()
  }
}
