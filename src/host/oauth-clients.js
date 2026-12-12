import { chmod, mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { ApiError } from './store.js'

const GOOGLE_ID = /^[0-9]+-[a-z0-9_-]+\.apps\.googleusercontent\.com$/i
const MICROSOFT_ID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i

function clean(value, max = 512) {
  return typeof value === 'string' ? value.trim().slice(0, max) : ''
}

export function normalizeProvider(value) {
  if (value === 'google' || value === 'microsoft') return value
  throw new ApiError('bad_oauth_provider', '不支持的网页登录服务商')
}

function validClient(provider, input = {}, existing = null) {
  const clientId = clean(input.clientId)
  const clientSecret = clean(input.clientSecret, 1024) || (provider === 'google' ? clean(existing?.clientSecret, 1024) : '')
  if (provider === 'google') {
    if (!GOOGLE_ID.test(clientId)) {
      throw new ApiError('bad_oauth_client', 'Google Client ID 应以 .apps.googleusercontent.com 结尾')
    }
    if (!clientSecret) throw new ApiError('bad_oauth_client', '请填写 Google Client Secret')
    return { clientId, clientSecret }
  }
  if (!MICROSOFT_ID.test(clientId)) {
    throw new ApiError('bad_oauth_client', 'Microsoft 应用（客户端）ID 应是标准 GUID')
  }
  return { clientId }
}

function mask(clientId) {
  if (typeof clientId !== 'string' || clientId.length < 12) return '已配置'
  return `${clientId.slice(0, 10)}…`
}

export class OAuthClients {
  constructor({ dir }) {
    this.dir = dir
    this.file = join(dir, 'oauth-clients.json')
    this.state = null
  }

  async init() {
    if (this.state) return
    await mkdir(this.dir, { recursive: true })
    try {
      const raw = JSON.parse(await readFile(this.file, 'utf8'))
      const clients = raw?.clients && typeof raw.clients === 'object' ? raw.clients : {}
      this.state = { version: 1, clients }
    } catch (error) {
      if (error?.code !== 'ENOENT') {
        // 配置损坏时保留文件，但从空配置启动；用户重新保存会覆盖。
        this.state = { version: 1, clients: {} }
        return
      }
      this.state = { version: 1, clients: {} }
    }
  }

  async flush() {
    const tmp = `${this.file}.${process.pid}.tmp`
    await writeFile(tmp, JSON.stringify(this.state, null, 2), { mode: 0o600 })
    await rename(tmp, this.file)
    try { await chmod(this.file, 0o600) } catch {}
  }

  async get(provider) {
    const key = normalizeProvider(provider)
    await this.init()
    const entry = this.state.clients[key]
    if (!entry || typeof entry.clientId !== 'string') return null
    return { ...entry }
  }

  async update(provider, input) {
    const key = normalizeProvider(provider)
    await this.init()
    const value = validClient(key, input, this.state.clients[key])
    this.state.clients[key] = value
    await this.flush()
    return this.publicView()
  }

  publicView() {
    const view = {
      google: { configured: false, clientId: '' },
      microsoft: { configured: false, clientId: '' },
    }
    if (!this.state) return view
    for (const provider of ['google', 'microsoft']) {
      const entry = this.state.clients[provider]
      if (entry && typeof entry.clientId === 'string') {
        view[provider] = { configured: true, clientId: mask(entry.clientId) }
      }
    }
    return view
  }
}
