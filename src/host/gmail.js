import nodemailer from 'nodemailer'
import { simpleParser } from 'mailparser'
import { htmlToText, sanitizeHtml } from './sanitize.js'

const ROOT = 'https://gmail.googleapis.com/gmail/v1/users/me'
const MAX_MESSAGE_BYTES = 8 * 1024 * 1024
const MAX_TEXT = 400_000
const MAX_ATTACHMENTS = 50
const REQUEST_TIMEOUT = 20_000
const ID_RE = /^[A-Za-z0-9_-]{1,200}$/

const SPECIAL_LABELS = {
  INBOX: '收件箱',
  SENT: '已发送',
  DRAFT: '草稿',
  STARRED: '已加星标',
  IMPORTANT: '重要',
  SPAM: '垃圾邮件',
  TRASH: '已删除',
  UNREAD: '未读',
  CHAT: '聊天',
}

export class GmailError extends Error {
  constructor(code, message, status = 502) {
    super(message)
    this.code = code
    this.status = status
  }
}

function safeId(value) {
  return typeof value === 'string' && ID_RE.test(value) ? value : ''
}

function addressList(value) {
  if (!Array.isArray(value)) return []
  return value
    .map((item) => ({ name: String(item?.name || ''), address: String(item?.address || '') }))
    .filter((item) => item.address)
}

function parseFromHeader(value) {
  const raw = typeof value === 'string' ? value.trim() : ''
  if (!raw) return []
  const match = /^(.*?)\s*<([^<>]+)>$/.exec(raw)
  if (match) return [{ name: match[1].replace(/^"|"$/g, '').trim(), address: match[2].trim() }]
  if (/^[^\s@<>]+@[^\s@<>]+$/.test(raw)) return [{ name: '', address: raw }]
  return [{ name: raw.slice(0, 250), address: '' }]
}

function headerValue(payload, name) {
  const headers = Array.isArray(payload?.headers) ? payload.headers : []
  const found = headers.find((item) => String(item?.name || '').toLowerCase() === name)
  return typeof found?.value === 'string' ? found.value : ''
}

function dateValue(internalDate) {
  const value = Number(internalDate)
  if (!Number.isFinite(value) || value <= 0) return ''
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? '' : date.toISOString()
}

async function api(path, accessToken, { method = 'GET', body, limit = 4_000_000, timeout = REQUEST_TIMEOUT } = {}) {
  let response
  try {
    response = await fetch(ROOT + path, {
      method,
      headers: {
        authorization: `Bearer ${accessToken}`,
        accept: 'application/json',
        ...(body ? { 'content-type': 'application/json' } : {}),
      },
      body,
      redirect: 'error',
      signal: AbortSignal.timeout(timeout),
    })
  } catch (error) {
    if (error?.name === 'TimeoutError' || error?.name === 'AbortError') {
      throw new GmailError('gmail_timeout', 'Gmail 服务响应超时，请稍后重试')
    }
    throw new GmailError('gmail_network', '无法连接 Gmail 服务（网络不可达）')
  }

  if (!response.ok) {
    await response.body?.cancel().catch(() => {})
    if (response.status === 401 || response.status === 403) {
      throw new GmailError('gmail_auth', 'Gmail 授权已失效，请删除该账户后重新用 Google 登录', 401)
    }
    if (response.status === 404) throw new GmailError('gmail_missing', 'Gmail 中找不到这封邮件', 404)
    if (response.status === 429) throw new GmailError('gmail_rate', 'Gmail 请求过于频繁，请稍后重试', 429)
    throw new GmailError('gmail_http', `Gmail 服务返回 HTTP ${response.status}`)
  }

  const text = await response.text()
  if (text.length > limit) throw new GmailError('gmail_oversize', 'Gmail 返回的数据超过插件上限', 413)
  try {
    return text ? JSON.parse(text) : {}
  } catch {
    throw new GmailError('gmail_invalid', 'Gmail 返回了无法解析的数据')
  }
}

export async function verifyGmail(accessToken, expectedEmail) {
  const profile = await api('/profile', accessToken)
  const email = typeof profile.emailAddress === 'string' ? profile.emailAddress : ''
  if (!email) throw new GmailError('gmail_invalid', 'Gmail 未返回账户信息')
  if (email.toLowerCase() !== String(expectedEmail || '').toLowerCase()) {
    throw new GmailError('gmail_account_mismatch', `Google 登录的是 ${email}，请重新添加对应账户`, 409)
  }
  return { email, messagesTotal: Number(profile.messagesTotal) || 0 }
}

export async function listGmailFolders(accessToken) {
  const data = await api('/labels', accessToken)
  const items = Array.isArray(data.labels) ? data.labels : []
  const folders = []
  for (const item of items) {
    const id = safeId(item?.id)
    if (!id) continue
    if (!SPECIAL_LABELS[id] && item?.type !== 'user') continue
    folders.push({
      path: id,
      name: String(SPECIAL_LABELS[id] || item?.name || id).slice(0, 250),
      specialUse: SPECIAL_LABELS[id] ? id : null,
      subscribed: true,
    })
    if (folders.length >= 60) break
  }
  if (!folders.some((folder) => folder.path === 'INBOX')) {
    folders.unshift({ path: 'INBOX', name: SPECIAL_LABELS.INBOX, specialUse: 'INBOX', subscribed: true })
  }
  return folders
}

export async function listGmailMessages(accessToken, label, { offset = 0, limit = 40 } = {}) {
  const folder = safeId(label || 'INBOX')
  if (!folder) throw new GmailError('bad_folder', 'Gmail 文件夹不正确', 400)
  const start = Math.max(0, Math.min(100_000, Number(offset) || 0))
  const count = Math.max(1, Math.min(60, Number(limit) || 40))
  const pageSize = Math.min(500, start + count)

  const params = new URLSearchParams({ labelIds: folder, maxResults: String(pageSize) })
  if (folder === 'SPAM' || folder === 'TRASH') params.set('includeSpamTrash', 'true')

  const [page, detail] = await Promise.all([
    api(`/messages?${params}`, accessToken),
    api(`/labels/${encodeURIComponent(folder)}`, accessToken).catch(() => ({})),
  ])
  const ids = (Array.isArray(page.messages) ? page.messages : [])
    .map((item) => safeId(item?.id))
    .filter(Boolean)
  const selected = ids.slice(start, start + count)

  const meta = new URLSearchParams({ format: 'metadata' })
  meta.append('metadataHeaders', 'Subject')
  meta.append('metadataHeaders', 'From')

  const messages = []
  for (let index = 0; index < selected.length; index += 40) {
    const chunk = await Promise.all(selected.slice(index, index + 40).map(async (id) => {
      try {
        const item = await api(`/messages/${encodeURIComponent(id)}?${meta}`, accessToken)
        const fromHeader = headerValue(item.payload, 'from')
        return {
          uid: id,
          subject: (headerValue(item.payload, 'subject') || '(无主题)').slice(0, 400),
          from: parseFromHeader(fromHeader),
          date: dateValue(item.internalDate),
          seen: !(Array.isArray(item.labelIds) && item.labelIds.includes('UNREAD')),
          size: Number(item.sizeEstimate) || 0,
          hasAttachments: false,
        }
      } catch (error) {
        if (error instanceof GmailError && error.code === 'gmail_missing') return null
        throw error
      }
    }))
    for (const item of chunk) if (item) messages.push(item)
  }

  const total = Number(detail?.messagesTotal ?? page?.resultSizeEstimate) || ids.length
  return {
    messages,
    total,
    hasMore: Boolean(page.nextPageToken) || start + count < total,
  }
}

function tooBigMessage(id) {
  return {
    uid: id,
    subject: '(邮件过大)',
    from: [],
    to: [],
    cc: [],
    date: '',
    messageId: null,
    text: '此邮件超过 8 MB，插件暂不下载完整内容。请到 Gmail 网页端查看。',
    html: '',
    attachments: [],
  }
}

export async function readGmailMessage(accessToken, label, id) {
  const messageId = safeId(id)
  const folder = safeId(label || 'INBOX')
  if (!messageId) throw new GmailError('bad_uid', 'Gmail 邮件编号不正确', 400)
  if (!folder) throw new GmailError('bad_folder', 'Gmail 文件夹不正确', 400)

  const minimal = await api(`/messages/${encodeURIComponent(messageId)}?format=minimal`, accessToken)
  if (Array.isArray(minimal.labelIds) && !minimal.labelIds.includes(folder)) {
    throw new GmailError('gmail_missing', '这封邮件不在当前文件夹中', 404)
  }
  if ((Number(minimal.sizeEstimate) || 0) > MAX_MESSAGE_BYTES) return tooBigMessage(messageId)

  const rawLimit = Math.ceil(MAX_MESSAGE_BYTES * 4 / 3) + 50_000
  const rawMessage = await api(`/messages/${encodeURIComponent(messageId)}?format=raw`, accessToken, { limit: rawLimit })
  const raw = typeof rawMessage.raw === 'string' ? rawMessage.raw : ''
  if (!raw || !/^[A-Za-z0-9_=-]+$/.test(raw)) throw new GmailError('gmail_invalid', 'Gmail 未返回邮件原文')

  let bytes
  try {
    bytes = Buffer.from(raw, 'base64url')
  } catch {
    throw new GmailError('gmail_invalid', 'Gmail 邮件原文无法解码')
  }
  if (bytes.length > MAX_MESSAGE_BYTES) return tooBigMessage(messageId)

  const parsed = await simpleParser(bytes, { skipImageLinks: true })
  const text = typeof parsed.text === 'string' ? parsed.text.slice(0, MAX_TEXT) : ''
  const html = sanitizeHtml(parsed.html)
  const attachments = (parsed.attachments || []).slice(0, MAX_ATTACHMENTS).map((item) => ({
    filename: (item.filename || '(未命名)').slice(0, 200),
    size: item.size || 0,
    contentType: item.contentType || 'application/octet-stream',
  }))

  return {
    uid: messageId,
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
}

export async function sendGmailMessage(accessToken, from, { to, cc, subject, text, inReplyTo }) {
  const transport = nodemailer.createTransport({ streamTransport: true, buffer: true, newline: 'windows' })
  try {
    const encoded = await transport.sendMail({
      from,
      to,
      cc: cc || undefined,
      subject,
      text,
      inReplyTo: inReplyTo || undefined,
      references: inReplyTo ? [inReplyTo] : undefined,
      disableFileAccess: true,
      disableUrlAccess: true,
    })
    if (!Buffer.isBuffer(encoded.message)) throw new GmailError('gmail_send_failed', 'Gmail 邮件编码失败')
    const delivered = await api('/messages/send', accessToken, {
      method: 'POST',
      body: JSON.stringify({ raw: encoded.message.toString('base64url') }),
    })
    if (typeof delivered.id !== 'string' || !delivered.id) {
      throw new GmailError('gmail_send_failed', 'Gmail API 未确认发送结果', 502)
    }
    return { messageId: delivered.id, accepted: [to] }
  } finally {
    transport.close()
  }
}
