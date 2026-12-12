import { ApiError } from './store.js'
import { refreshAccessToken } from './oauth.js'

export function createAuth({ store, clients }) {
  const cache = new Map()

  async function accessToken(account) {
    if (!account?.oauth) throw new ApiError('not_oauth', '该账户不是网页登录账户', 400)
    const cached = cache.get(account.id)
    if (cached && cached.expires > Date.now() + 60_000) return cached.access
    const client = await clients.get(account.oauth)
    if (!client) {
      throw new ApiError('oauth_not_configured', '网页登录应用未配置，请先在账户设置中填写应用信息', 409)
    }
    const refreshToken = await store.refreshToken(account.id)
    let token
    try {
      token = await refreshAccessToken(account.oauth, client, refreshToken)
    } catch (error) {
      cache.delete(account.id)
      throw error
    }
    if (token.refresh !== refreshToken) await store.updateRefreshToken(account.id, token.refresh)
    cache.set(account.id, { access: token.access, expires: token.expires })
    return token.access
  }

  function prime(id, token) {
    if (typeof id !== 'string' || !token || typeof token.access !== 'string') return
    cache.set(id, {
      access: token.access,
      expires: Number.isFinite(token.expires) ? token.expires : Date.now() + 3_600_000,
    })
  }

  function forget(id) {
    cache.delete(id)
  }

  return { accessToken, prime, forget }
}
