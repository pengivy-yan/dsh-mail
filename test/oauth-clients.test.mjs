import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { OAuthClients } from '../src/host/oauth-clients.js'

const GOOGLE_ID = '123456789012-abc_def.apps.googleusercontent.com'
const MICROSOFT_ID = '11111111-2222-3333-4444-555555555555'

async function withClients(fn) {
  const dir = await mkdtemp(join(tmpdir(), 'dsh-mail-clients-'))
  try {
    const clients = new OAuthClients({ dir })
    await clients.init()
    await fn(clients, dir)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

test('saves oauth clients, masks their ids and keeps a saved google secret', async () => {
  await withClients(async (clients, dir) => {
    const view = await clients.update('google', { clientId: GOOGLE_ID, clientSecret: 'first-secret' })
    assert.equal(view.google.configured, true)
    assert.match(view.google.clientId, /…$/)
    assert.equal(view.google.clientId.includes('abc_def'), false)

    await clients.update('google', { clientId: GOOGLE_ID })
    const saved = await clients.get('google')
    assert.equal(saved.clientSecret, 'first-secret')

    const raw = JSON.parse(await readFile(join(dir, 'oauth-clients.json'), 'utf8'))
    assert.equal(raw.version, 1)
    assert.equal(raw.clients.google.clientId, GOOGLE_ID)
  })
})

test('accepts a microsoft application id and rejects malformed ids', async () => {
  await withClients(async (clients) => {
    const view = await clients.update('microsoft', { clientId: MICROSOFT_ID })
    assert.equal(view.microsoft.configured, true)
    await assert.rejects(() => clients.update('microsoft', { clientId: 'not-a-guid' }), /GUID/)
    await assert.rejects(() => clients.update('google', { clientId: '123.apps.example.com', clientSecret: 'x' }), /googleusercontent/)
  })
})
