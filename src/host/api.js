import { ApiError, normalizeAccount } from './store.js'
import { translateText } from './translate.js'

const MAX_RECIPIENTS = 20
const EMAIL_RE = /^[^\s@<>()",;:]+@[^\s@<>()",;:]+\.[^\s@<>()",;:]+$/

function oauthOnly(input) {
  return input?.provider === 'gmail' || input?.provider === 'outlook'
}

function parseRecipients(value, field) {
  if (!value) return []
  const list = (Array.isArray(value) ? value : String(value).split(/[;,]/))
    .map((item) => String(item).trim())
    .filter(Boolean)
  if (list.length > MAX_RECIPIENTS) throw new ApiError('too_many_recipients', `收件人最多 ${MAX_RECIPIENTS} 个`)
  for (const address of list) {
    if (!EMAIL_RE.test(address)) throw new ApiError('bad_recipient', `收件人地址不正确：${address.slice(0, 80)}`)
  }
  return list
}

function textField(value, max, code, message) {
  if (value === undefined || value === null) return ''
  if (typeof value !== 'string') throw new ApiError(code, message)
  if (value.length > max) throw new ApiError(code, message)
  return value
}

export function createService({ store, mail, auth, oauth, clients, ctx }) {
  async function accountAuth(id) {
    if (typeof id !== 'string' || !/^[0-9a-f-]{36}$/i.test(id)) throw new ApiError('bad_account', '账户编号不正确')
    const account = await store.get(id)
    if (!account) throw new ApiError('not_found', '账户不存在', 404)
    if (account.oauth) {
      return { account, auth: { accessToken: await auth.accessToken(account) } }
    }
    const password = await store.secret(id)
    return { account, auth: { password }, password }
  }

  return async function call(method, pathname, body = {}) {
    try {
      if (method === 'GET' && pathname === '/mail-api/state') {
        await clients.init()
        return { status: 200, body: { ok: true, data: { accounts: await store.list(), oauth: clients.publicView() } } }
      }
      if (method === 'GET' && pathname === '/mail-api/oauth/status') {
        await clients.init()
        return { status: 200, body: { ok: true, data: { clients: clients.publicView() } } }
      }
      if (method !== 'POST') throw new ApiError('method_not_allowed', '不支持的请求方法', 405)

      switch (pathname) {
        case '/mail-api/oauth/config': {
          const provider = textField(body?.provider, 16, 'bad_oauth_provider', '不支持的网页登录服务商')
          const view = await clients.update(provider, {
            clientId: body?.clientId,
            clientSecret: body?.clientSecret,
          })
          return { status: 200, body: { ok: true, data: { clients: view } } }
        }
        case '/mail-api/oauth/start': {
          const provider = textField(body?.provider, 16, 'bad_oauth_provider', '不支持的网页登录服务商')
          const flow = await oauth.start(provider)
          return { status: 200, body: { ok: true, data: flow } }
        }
        case '/mail-api/oauth/poll': {
          const state = textField(body?.state, 200, 'bad_oauth_state', '登录状态不正确')
          const result = oauth.poll(state)
          return { status: 200, body: { ok: true, data: result } }
        }
        case '/mail-api/accounts/test': {
          const input = normalizeAccount(body)
          if (oauthOnly(input)) {
            throw new ApiError('oauth_required', 'Gmail / Outlook 请使用网页登录添加，不需要授权码；请点上方「使用 Google / Microsoft 登录」', 400)
          }
          const password = textField(body?.password, 1024, 'bad_password', '授权码不正确')
          if (!password) throw new ApiError('missing_password', '请填写授权码或密码')
          await mail.testImap(input, { password })
          return { status: 200, body: { ok: true, data: { connected: true } } }
        }
        case '/mail-api/accounts/add': {
          const input = normalizeAccount(body)
          if (oauthOnly(input)) {
            throw new ApiError('oauth_required', 'Gmail / Outlook 请使用网页登录添加，不需要授权码；请点上方「使用 Google / Microsoft 登录」', 400)
          }
          const password = textField(body?.password, 1024, 'bad_password', '授权码不正确')
          if (!password) throw new ApiError('missing_password', '请填写授权码或密码')
          await mail.testImap(input, { password })
          const account = await store.add(input, password)
          return { status: 200, body: { ok: true, data: { account } } }
        }
        case '/mail-api/accounts/remove': {
          const id = textField(body?.id, 64, 'bad_account', '账户编号不正确')
          auth.forget(id)
          await store.remove(id)
          return { status: 200, body: { ok: true, data: { removed: true } } }
        }
        case '/mail-api/accounts/verify': {
          const { account, auth: credentials } = await accountAuth(body?.id)
          const result = await mail.verifyAccount(account, credentials)
          return { status: 200, body: { ok: true, data: result } }
        }
        case '/mail-api/folders': {
          const { account, auth: credentials } = await accountAuth(body?.id)
          const folders = await mail.listFolders(account, credentials)
          return { status: 200, body: { ok: true, data: { folders } } }
        }
        case '/mail-api/messages': {
          const { account, auth: credentials } = await accountAuth(body?.id)
          const folder = textField(body?.folder, 512, 'bad_folder', '文件夹不正确') || 'INBOX'
          const offset = Math.max(0, Math.min(100_000, Number(body?.offset) || 0))
          const limit = Math.max(1, Math.min(60, Number(body?.limit) || 40))
          const result = await mail.listMessages(account, credentials, folder, { offset, limit })
          return { status: 200, body: { ok: true, data: result } }
        }
        case '/mail-api/message': {
          const { account, auth: credentials } = await accountAuth(body?.id)
          const folder = textField(body?.folder, 512, 'bad_folder', '文件夹不正确') || 'INBOX'
          const uid = body?.uid
          if ((typeof uid !== 'number' && typeof uid !== 'string') || String(uid).length > 200) {
            throw new ApiError('bad_uid', '邮件编号不正确')
          }
          const message = await mail.readMessage(account, credentials, folder, uid)
          return { status: 200, body: { ok: true, data: { message } } }
        }
        case '/mail-api/translate': {
          const result = await translateText(ctx, body)
          return { status: 200, body: { ok: true, data: result } }
        }
        case '/mail-api/send': {
          if (body?.confirm !== true) throw new ApiError('confirm_required', '发送前需要再次确认')
          const { account, auth: credentials } = await accountAuth(body?.id)
          const to = parseRecipients(body?.to, '收件人')
          if (to.length === 0) throw new ApiError('missing_recipient', '请填写收件人')
          const cc = parseRecipients(body?.cc, '抄送')
          const subject = textField(body?.subject, 200, 'bad_subject', '主题过长').replace(/[\r\n]+/g, ' ').trim() || '(无主题)'
          const text = textField(body?.text, 100_000, 'bad_body', '正文过长')
          const inReplyTo = textField(body?.inReplyTo, 998, 'bad_reply', '回复标识不正确').trim() || undefined
          if (inReplyTo && !/^<[^<>\r\n]+@[^<>\r\n]+>$/.test(inReplyTo)) throw new ApiError('bad_reply', '回复标识不正确')
          if (text.trim() === '') throw new ApiError('empty_body', '正文不能为空')
          const result = await mail.sendMessage(account, credentials, { to: to.join(', '), cc: cc.join(', '), subject, text, inReplyTo })
          return { status: 200, body: { ok: true, data: result } }
        }
        default:
          throw new ApiError('not_found', '接口不存在', 404)
      }
    } catch (error) {
      const status = Number.isInteger(error?.status) ? error.status : 500
      return {
        status,
        body: {
          ok: false,
          error: {
            code: typeof error?.code === 'string' ? error.code : 'internal',
            message: typeof error?.message === 'string' && error.message ? error.message.slice(0, 500) : '服务器内部错误',
          },
        },
      }
    }
  }
}
