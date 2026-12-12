import { randomUUID } from 'node:crypto'
import { chmod, mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

const MAX_ACCOUNTS = 30
const OAUTH_PROVIDERS = new Set(['google', 'microsoft'])

export class ApiError extends Error {
  constructor(code, message, status = 400) {
    super(message)
    this.code = code
    this.status = status
  }
}

function assert(condition, code, message) {
  if (!condition) throw new ApiError(code, message)
}

function clean(value, max) {
  return typeof value === 'string' ? value.trim().slice(0, max) : ''
}

function validHost(host) {
  return /^[a-zA-Z0-9.-]{1,253}$/.test(host) && !host.startsWith('.') && !host.endsWith('.')
}

function validEmail(email) {
  return /^[^\s@<>()",;:]+@[^\s@<>()",;:]+\.[^\s@<>()",;:]+$/.test(email)
}

export function normalizeAccount(input = {}) {
  const provider = clean(input.provider, 16) || 'custom'
  assert(['163', '126', 'qq', 'gmail', 'outlook', 'custom'].includes(provider), 'bad_provider', '不支持的邮箱服务商')
  const email = clean(input.email, 254).toLowerCase()
  assert(validEmail(email), 'bad_email', '邮箱地址格式不正确')
  const username = clean(input.username, 254) || email
  const label = clean(input.label, 64) || email
  const imapHost = clean(input?.imap?.host, 253)
  const smtpHost = clean(input?.smtp?.host, 253)
  assert(validHost(imapHost), 'bad_imap_host', 'IMAP 服务器地址不正确')
  assert(validHost(smtpHost), 'bad_smtp_host', 'SMTP 服务器地址不正确')
  const imapPort = Number(input?.imap?.port)
  const smtpPort = Number(input?.smtp?.port)
  assert(Number.isInteger(imapPort) && imapPort > 0 && imapPort < 65536, 'bad_imap_port', 'IMAP 端口不正确')
  assert(Number.isInteger(smtpPort) && smtpPort > 0 && smtpPort < 65536, 'bad_smtp_port', 'SMTP 端口不正确')
  return {
    provider,
    email,
    username,
    label,
    imap: { host: imapHost, port: imapPort, secure: input?.imap?.secure !== false },
    smtp: { host: smtpHost, port: smtpPort, secure: input?.smtp?.secure !== false },
    rejectUnauthorized: input?.rejectUnauthorized !== false,
  }
}

export class AccountStore {
  constructor({ dir, credentials, owner = 'dsh-mail' }) {
    this.dir = dir
    this.file = join(dir, 'accounts.json')
    this.credentials = credentials
    this.owner = owner
    this.state = null
    this.queue = Promise.resolve()
  }

  async init() {
    if (this.state) return
    await mkdir(this.dir, { recursive: true })
    try {
      const raw = JSON.parse(await readFile(this.file, 'utf8'))
      const accounts = Array.isArray(raw?.accounts) ? raw.accounts : []
      this.state = { version: 1, accounts }
    } catch (error) {
      if (error?.code !== 'ENOENT') throw error
      this.state = { version: 1, accounts: [] }
    }
  }

  async flush() {
    const tmp = `${this.file}.${process.pid}.tmp`
    await writeFile(tmp, JSON.stringify(this.state, null, 2), { mode: 0o600 })
    await rename(tmp, this.file)
    try { await chmod(this.file, 0o600) } catch {}
  }

  serial(fn) {
    const run = this.queue.then(fn, fn)
    this.queue = run.catch(() => {})
    return run
  }

  key(id) {
    if (typeof id !== 'string' || !/^[a-zA-Z0-9-]+$/.test(id)) {
      throw new Error('凭据 key 段不合法：账户 ID 只能包含字母、数字和连字符')
    }
    return `${this.owner}/id-${id}`
  }

  publicView(account) {
    return {
      id: account.id,
      label: account.label,
      email: account.email,
      username: account.username,
      provider: account.provider,
      oauth: account.oauth || null,
      imap: account.imap,
      smtp: account.smtp,
      rejectUnauthorized: account.rejectUnauthorized,
      createdAt: account.createdAt,
    }
  }

  async list() {
    await this.init()
    return this.state.accounts.map((account) => this.publicView(account))
  }

  async get(id) {
    await this.init()
    return this.state.accounts.find((account) => account.id === id)
  }

  async add(input, password) {
    await this.init()
    return this.serial(async () => {
      assert(this.state.accounts.length < MAX_ACCOUNTS, 'too_many_accounts', `最多只能添加 ${MAX_ACCOUNTS} 个账户`)
      assert(typeof password === 'string' && password.length > 0, 'missing_password', '请填写授权码或密码')
      assert(password.length <= 1024, 'bad_password', '授权码过长')
      const account = { ...normalizeAccount(input), id: randomUUID(), createdAt: new Date().toISOString() }
      await this.credentials.modifyRecord(this.key(account.id), async () => ({
        kind: 'grant',
        payload: { password },
      }))
      this.state.accounts.push(account)
      try {
        await this.flush()
      } catch (error) {
        this.state.accounts = this.state.accounts.filter((item) => item.id !== account.id)
        await this.credentials.deleteRecord(this.key(account.id)).catch(() => {})
        throw error
      }
      return this.publicView(account)
    })
  }

  async addOAuth(input, { oauth, refreshToken } = {}) {
    await this.init()
    return this.serial(async () => {
      assert(OAUTH_PROVIDERS.has(oauth), 'bad_oauth_provider', '不支持的网页登录服务商')
      assert(typeof refreshToken === 'string' && refreshToken.length > 0, 'missing_refresh_token', '网页登录没有返回可续期授权')
      assert(refreshToken.length <= 4096, 'bad_refresh_token', '网页登录授权过长')
      assert(this.state.accounts.length < MAX_ACCOUNTS, 'too_many_accounts', `最多只能添加 ${MAX_ACCOUNTS} 个账户`)
      const account = {
        ...normalizeAccount(input),
        id: randomUUID(),
        createdAt: new Date().toISOString(),
        oauth,
      }
      await this.credentials.modifyRecord(this.key(account.id), async () => ({
        kind: 'grant',
        payload: { refreshToken },
      }))
      this.state.accounts.push(account)
      try {
        await this.flush()
      } catch (error) {
        this.state.accounts = this.state.accounts.filter((item) => item.id !== account.id)
        await this.credentials.deleteRecord(this.key(account.id)).catch(() => {})
        throw error
      }
      return this.publicView(account)
    })
  }

  async remove(id) {
    await this.init()
    return this.serial(async () => {
      const account = this.state.accounts.find((item) => item.id === id)
      assert(account, 'not_found', '账户不存在', 404)
      this.state.accounts = this.state.accounts.filter((item) => item.id !== id)
      await this.flush()
      await this.credentials.deleteRecord(this.key(id)).catch(() => {})
      return { id }
    })
  }

  async secret(id) {
    const record = await this.credentials.readRecord(this.key(id))
    const payload = record?.payload
    if (payload && typeof payload === 'object' && typeof payload.refreshToken === 'string') {
      throw new ApiError('oauth_account', '该账户使用网页登录，不需要授权码', 409)
    }
    const password = payload && typeof payload === 'object' ? payload.password : undefined
    if (typeof password !== 'string' || password.length === 0) {
      throw new ApiError('missing_credential', '该账户的授权码不在凭据库中，请删除后重新添加', 409)
    }
    return password
  }

  async refreshToken(id) {
    const record = await this.credentials.readRecord(this.key(id))
    const payload = record?.payload
    const token = payload && typeof payload === 'object' ? payload.refreshToken : undefined
    if (typeof token !== 'string' || token.length === 0) {
      throw new ApiError('missing_refresh_token', '该账户的网页登录授权不在凭据库中，请删除后重新登录', 409)
    }
    return token
  }

  async updateRefreshToken(id, token) {
    if (typeof token !== 'string' || token.length === 0 || token.length > 4096) {
      throw new ApiError('bad_refresh_token', '网页登录授权无效', 409)
    }
    await this.credentials.modifyRecord(this.key(id), async () => ({
      kind: 'grant',
      payload: { refreshToken: token },
    }))
  }
}

export { MAX_ACCOUNTS }
