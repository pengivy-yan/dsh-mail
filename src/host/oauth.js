import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { createServer } from 'node:http'
import { ApiError } from './store.js'
import { identityFromResponse } from './oidc.js'

const FLOW_TIMEOUT = 180_000
const MAX_PENDING = 5

export const PROVIDERS = {
  google: {
    authorize: 'https://accounts.google.com/o/oauth2/v2/auth',
    token: 'https://oauth2.googleapis.com/token',
    scope: 'openid email https://mail.google.com/',
    loopback: '127.0.0.1',
    profile: (email) => ({
      provider: 'gmail',
      label: 'Gmail',
      email,
      username: email,
      imap: { host: 'imap.gmail.com', port: 993, secure: true },
      smtp: { host: 'smtp.gmail.com', port: 465, secure: true },
      rejectUnauthorized: true,
    }),
  },
  microsoft: {
    authorize: 'https://login.microsoftonline.com/consumers/oauth2/v2.0/authorize',
    token: 'https://login.microsoftonline.com/consumers/oauth2/v2.0/token',
    scope: 'openid profile email offline_access https://outlook.office.com/IMAP.AccessAsUser.All https://outlook.office.com/SMTP.Send',
    loopback: 'localhost',
    profile: (email) => ({
      provider: 'outlook',
      label: 'Outlook',
      email,
      username: email,
      imap: { host: 'outlook.office365.com', port: 993, secure: true },
      smtp: { host: 'smtp-mail.outlook.com', port: 587, secure: false },
      rejectUnauthorized: true,
    }),
  },
}

function oauthError(code, message, status = 502) {
  return new ApiError(code, message, status)
}

function tokenMessage(data, status) {
  if (data?.error === 'invalid_grant') {
    return oauthError('oauth_invalid_grant', '授权已过期或被撤销，请重新用网页登录连接邮箱', 409)
  }
  if (data?.error === 'invalid_client' || data?.error === 'unauthorized_client') {
    return oauthError('oauth_invalid_client', '应用注册信息未被服务商接受，请检查 Client ID / Secret', 409)
  }
  return oauthError('oauth_failed', `服务商未完成授权（HTTP ${status}）`)
}

async function tokenRequest(provider, client, params) {
  const { old_refresh: oldRefresh, ...bodyParams } = params
  let response
  try {
    response = await fetch(PROVIDERS[provider].token, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        ...bodyParams,
        client_id: client.clientId,
        ...(provider === 'google' && client.clientSecret ? { client_secret: client.clientSecret } : {}),
      }),
      signal: AbortSignal.timeout(15_000),
      redirect: 'error',
    })
  } catch {
    throw oauthError('oauth_network', '无法连接官方授权服务器，请检查网络后重试')
  }
  const data = await response.json().catch(() => ({}))
  if (!response.ok || typeof data?.access_token !== 'string' || !data.access_token) {
    throw tokenMessage(data, response.status)
  }
  const refresh = typeof data.refresh_token === 'string' && data.refresh_token
    ? data.refresh_token
    : (typeof oldRefresh === 'string' ? oldRefresh : '')
  if (!refresh) throw oauthError('oauth_no_refresh', '服务商没有发放可续期的授权，请重新登录并同意邮件权限')
  const seconds = Number.isFinite(Number(data.expires_in)) ? Number(data.expires_in) : 3600
  return {
    access: data.access_token,
    refresh,
    expires: Date.now() + Math.max(0, seconds) * 1000,
    idToken: typeof data.id_token === 'string' ? data.id_token : undefined,
  }
}

export function refreshAccessToken(provider, client, refreshToken) {
  const key = provider === 'google' || provider === 'microsoft' ? provider : null
  if (!key) throw oauthError('bad_oauth_provider', '不支持的网页登录服务商', 400)
  return tokenRequest(key, client, {
    grant_type: 'refresh_token',
    refresh_token: refreshToken,
    old_refresh: refreshToken,
  })
}

export function exchangeCode(provider, client, { code, redirect, verifier }) {
  return tokenRequest(provider, client, {
    grant_type: 'authorization_code',
    code,
    redirect_uri: redirect,
    code_verifier: verifier,
  })
}

function authorizeUrl(provider, client, redirect, state, verifier, nonce) {
  const url = new URL(PROVIDERS[provider].authorize)
  url.search = new URLSearchParams({
    client_id: client.clientId,
    redirect_uri: redirect,
    response_type: 'code',
    scope: PROVIDERS[provider].scope,
    state,
    code_challenge: createHash('sha256').update(verifier).digest('base64url'),
    code_challenge_method: 'S256',
    nonce,
    ...(provider === 'google'
      ? { access_type: 'offline', prompt: 'consent' }
      : { prompt: 'select_account' }),
  }).toString()
  return url.href
}

function page(title, message) {
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>${title}</title></head>`
    + '<body style="font-family:system-ui,-apple-system,sans-serif;padding:40px;line-height:1.6">'
    + `<h1 style="font-size:20px">${title}</h1><p>${message}</p>`
    + '<p style="opacity:.65;font-size:13px">可以关闭此页面，返回 DSH 继续操作。</p></body></html>'
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[character]))
}

function sendPage(res, status, html) {
  const body = Buffer.from(html, 'utf8')
  res.writeHead(status, {
    'content-type': 'text/html; charset=utf-8',
    'content-length': body.length,
    'cache-control': 'no-store',
    'referrer-policy': 'no-referrer',
    'connection': 'close',
    'x-content-type-options': 'nosniff',
  })
  res.end(body)
}

function sameSecret(left, right) {
  if (typeof left !== 'string' || typeof right !== 'string' || left.length !== right.length) return false
  return timingSafeEqual(Buffer.from(left), Buffer.from(right))
}

export function createOAuthFlow({ store, clients, mail, auth, timeout = FLOW_TIMEOUT }) {
  const pending = new Map()

  function cleanup(state) {
    const entry = pending.get(state)
    if (!entry) return
    clearTimeout(entry.timer)
    if (entry.server) {
      try { entry.server.close() } catch {}
    }
    pending.delete(state)
  }

  function scheduleCleanup(state, delay) {
    const entry = pending.get(state)
    if (!entry) return
    clearTimeout(entry.timer)
    entry.timer = setTimeout(() => cleanup(state), delay)
    entry.timer.unref?.()
  }

  async function handleCallback(entry, req, res) {
    const fail = (status, message) => {
      entry.status = 'error'
      entry.message = message
      sendPage(res, status, page('登录未完成', escapeHtml(message)))
      scheduleCleanup(entry.state, 120_000)
    }
    try {
      if (req.method !== 'GET') { fail(405, '不支持的请求方法'); return }
      const url = new URL(req.url || '/', 'http://localhost')
      if (url.pathname !== '/oauth/callback') { fail(404, '页面不存在'); return }
      if (req.headers.host !== entry.expectedHost) { fail(400, '回调地址不匹配'); return }
      if (!sameSecret(url.searchParams.get('state') || '', entry.state)) { fail(400, '授权状态不匹配'); return }
      if (url.searchParams.has('error')) { fail(400, '授权已取消或未同意邮件权限'); return }
      const code = url.searchParams.get('code')
      if (!code || code.length > 4096) { fail(400, '授权码无效'); return }

      const token = await exchangeCode(entry.provider, entry.client, {
        code,
        redirect: entry.redirect,
        verifier: entry.verifier,
      })
      if (!token.idToken) throw oauthError('oauth_no_identity', '服务商没有返回账号身份')
      const email = await identityFromResponse(entry.provider, token.idToken, entry.client.clientId, entry.nonce)
      const profile = PROVIDERS[entry.provider].profile(email)
      await mail.testImap(profile, { accessToken: token.access })
      const account = await store.addOAuth(profile, { oauth: entry.provider, refreshToken: token.refresh })
      auth.prime(account.id, { access: token.access, expires: token.expires })
      entry.status = 'done'
      entry.email = email
      entry.account = account
      sendPage(res, 200, page('登录成功', `${escapeHtml(email)} 已连接。`))
      if (entry.server) {
        entry.server.close()
        entry.server = undefined
      }
      scheduleCleanup(entry.state, 120_000)
    } catch (error) {
      fail(400, error?.message || '登录未完成，请重试')
    }
  }

  async function start(provider) {
    if (!PROVIDERS[provider]) throw new ApiError('bad_oauth_provider', '不支持的网页登录服务商', 400)
    if (pending.size >= MAX_PENDING) throw new ApiError('too_many_oauth', '登录请求过多，请稍后再试', 429)
    const client = await clients.get(provider)
    if (!client) {
      throw new ApiError('oauth_not_configured', `请先在设置中填写 ${provider === 'google' ? 'Google' : 'Microsoft'} 应用 Client ID`, 409)
    }
    const state = randomBytes(32).toString('base64url')
    const verifier = randomBytes(48).toString('base64url')
    const nonce = randomBytes(32).toString('base64url')
    const host = PROVIDERS[provider].loopback
    const server = createServer({ maxHeaderSize: 8192 })
    server.requestTimeout = 10_000
    server.headersTimeout = 10_000
    await new Promise((resolve, reject) => {
      server.once('error', reject)
      server.listen(0, host, () => {
        server.off('error', reject)
        resolve()
      })
    }).catch(() => {
      throw new ApiError('oauth_listen_failed', '无法开启本机授权回调，请稍后重试', 500)
    })
    const address = server.address()
    if (!address || typeof address === 'string') {
      server.close()
      throw new ApiError('oauth_listen_failed', '无法取得本机授权回调地址', 500)
    }
    const expectedHost = `${host}:${address.port}`
    const redirect = `http://${expectedHost}/oauth/callback`
    const entry = {
      state, provider, client, verifier, nonce, redirect, expectedHost, server,
      status: 'pending', timer: undefined, account: null, email: null, message: null,
    }
    pending.set(state, entry)
    entry.timer = setTimeout(() => {
      if (entry.status === 'pending') {
        entry.status = 'error'
        entry.message = '登录超时，请重试'
      }
      if (entry.server) {
        try { entry.server.close() } catch {}
        entry.server = undefined
      }
    }, timeout)
    entry.timer.unref?.()
    server.on('request', (req, res) => { void handleCallback(entry, req, res) })
    return {
      state,
      url: authorizeUrl(provider, client, redirect, state, verifier, nonce),
      redirect,
    }
  }

  function poll(state) {
    if (typeof state !== 'string' || !/^[-_a-zA-Z0-9]{20,200}$/.test(state)) {
      throw new ApiError('bad_oauth_state', '登录状态不正确', 400)
    }
    const entry = pending.get(state)
    if (!entry) throw new ApiError('oauth_state_unknown', '登录会话不存在或已过期，请重新发起登录', 404)
    if (entry.status === 'pending') return { status: 'pending' }
    if (entry.status === 'error') {
      const message = entry.message || '登录失败'
      cleanup(state)
      return { status: 'error', message }
    }
    const result = { status: 'done', email: entry.email, account: entry.account }
    cleanup(state)
    return result
  }

  function dispose() {
    for (const state of [...pending.keys()]) cleanup(state)
  }

  return { start, poll, dispose }
}
