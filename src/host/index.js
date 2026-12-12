import { homedir } from 'node:os'
import { join } from 'node:path'
import { createService } from './api.js'
import { createAuth } from './auth.js'
import { listFolders, listMessages, readMessage, sendMessage, testImap, verifyAccount } from './mail.js'
import { createOAuthFlow } from './oauth.js'
import { OAuthClients } from './oauth-clients.js'
import { AccountStore } from './store.js'

export const name = 'dsh-mail'
export const inject = ['webServer', 'credentials', 'llm']

const MAX_BODY = 64 * 1024
const SUBSCRIBER = '/mail-api'

function sendJson(res, status, payload) {
  const text = JSON.stringify(payload)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(text),
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
  })
  res.end(text)
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let size = 0
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > MAX_BODY) {
        reject(Object.assign(new Error('请求体过大'), { status: 413, code: 'body_too_large' }))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8')
      if (raw.trim() === '') return resolve({})
      try {
        resolve(JSON.parse(raw))
      } catch {
        reject(Object.assign(new Error('请求体不是合法 JSON'), { status: 400, code: 'bad_json' }))
      }
    })
    req.on('error', reject)
  })
}

export function apply(ctx) {
  const home = process.env.DSH_HOME || join(homedir(), '.dsh')
  const dir = join(home, 'mail')
  const store = new AccountStore({ dir, credentials: ctx.credentials })
  const clients = new OAuthClients({ dir })
  const auth = createAuth({ store, clients })
  const mail = { testImap, verifyAccount, listFolders, listMessages, readMessage, sendMessage }
  const oauth = createOAuthFlow({ store, clients, mail, auth })
  const service = createService({ store, mail, auth, oauth, clients, ctx })

  const allowedOrigins = () => {
    const list = new Set()
    try { list.add(ctx.webServer.getOrigin()) } catch {}
    try {
      const port = ctx.webServer.port
      list.add(`http://127.0.0.1:${port}`)
      list.add(`http://localhost:${port}`)
    } catch {}
    return list
  }

  const handler = async (req, res) => {
    try {
      const url = new URL(req.url || '/', 'http://dsh.local')
      if (req.method === 'OPTIONS') {
        sendJson(res, 405, { ok: false, error: { code: 'method_not_allowed', message: '不支持的请求方法' } })
        return
      }
      if (req.method === 'POST') {
        const origin = req.headers.origin
        if (typeof origin === 'string' && origin !== 'null' && !allowedOrigins().has(origin)) {
          sendJson(res, 403, { ok: false, error: { code: 'forbidden_origin', message: '来源不被允许' } })
          return
        }
        if (req.headers['x-dsh-mail-client'] !== '1') {
          sendJson(res, 403, { ok: false, error: { code: 'forbidden_client', message: '缺少客户端标识' } })
          return
        }
        const type = String(req.headers['content-type'] || '')
        if (!type.toLowerCase().startsWith('application/json')) {
          sendJson(res, 415, { ok: false, error: { code: 'bad_content_type', message: '请求必须是 JSON' } })
          return
        }
      }
      const body = req.method === 'POST' ? await readBody(req) : {}
      const result = await service(req.method, url.pathname, body)
      sendJson(res, result.status, result.body)
    } catch (error) {
      const status = Number.isInteger(error?.status) ? error.status : 400
      sendJson(res, status, {
        ok: false,
        error: {
          code: typeof error?.code === 'string' ? error.code : 'bad_request',
          message: typeof error?.message === 'string' ? error.message.slice(0, 300) : '请求失败',
        },
      })
    }
  }

  ctx.effect(() => () => oauth.dispose())
  ctx.effect(() => ctx.webServer.register({ kind: 'prefix', path: SUBSCRIBER, handler }))
}
