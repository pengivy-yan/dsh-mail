import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { createService } from '../src/host/api.js'
import { AccountStore } from '../src/host/store.js'

function fakeCredentials() {
  const records = new Map()
  return {
    records,
    async readRecord(key) { return records.get(key) },
    async modifyRecord(key, mutation) {
      const next = await mutation(records.get(key))
      if (next !== undefined) records.set(key, next)
      return records.get(key)
    },
    async deleteRecord(key) { records.delete(key) },
  }
}

const accountInput = {
  provider: '163',
  email: 'someone@example.com',
  label: '测试邮箱',
  username: 'someone@example.com',
  password: 'auth-code',
  imap: { host: 'imap.163.com', port: 993, secure: true },
  smtp: { host: 'smtp.163.com', port: 465, secure: true },
  rejectUnauthorized: true,
}

async function setup(overrides = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'dsh-mail-api-'))
  const store = new AccountStore({ dir, credentials: fakeCredentials() })
  const calls = []
  const mail = {
    async testImap(account, credentials) { calls.push(['testImap', account.email, credentials]); return { folders: 3 } },
    async listFolders(account, credentials) { calls.push(['listFolders', credentials]); return [{ path: 'INBOX', name: 'INBOX' }] },
    async listMessages(account, credentials, folder, options) { calls.push(['listMessages', folder, options, credentials]); return { messages: [], total: 0, hasMore: false } },
    async readMessage(account, credentials, folder, uid) { calls.push(['readMessage', folder, uid]); return { uid, subject: 'hi' } },
    async sendMessage(account, credentials, message) { calls.push(['sendMessage', message]); return { messageId: 'mid' } },
    async verifyAccount() { return { imap: true, smtp: true, errors: [] } },
    ...overrides,
  }
  const auth = {
    async accessToken() { return 'access-token' },
    prime() {},
    forget() {},
  }
  const clients = {
    async init() {},
    publicView() { return { google: { configured: false, clientId: '' }, microsoft: { configured: false, clientId: '' } } },
    async update() { return this.publicView() },
    async get() { return null },
  }
  const oauth = {
    async start() { return { state: 's'.repeat(32), url: 'https://example.test/auth', redirect: 'http://127.0.0.1:1/cb' } },
    poll() { return { status: 'pending' } },
    dispose() {},
  }
  const service = createService({ store, mail, auth, oauth, clients })
  return { dir, store, calls, service, auth, clients, oauth }
}

async function addAccount(service) {
  const result = await service('POST', '/mail-api/accounts/add', accountInput)
  assert.equal(result.status, 200, JSON.stringify(result.body))
  return result.body.data.account
}

test('state returns public accounts only', async () => {
  const { dir, service } = await setup()
  try {
    const account = await addAccount(service)
    const result = await service('GET', '/mail-api/state', {})
    assert.equal(result.body.data.accounts[0].id, account.id)
    assert.equal(JSON.stringify(result.body).includes('auth-code'), false)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('add tests the connection before saving', async () => {
  const { dir, calls, service } = await setup()
  try {
    await addAccount(service)
    assert.equal(calls[0][0], 'testImap')
    assert.equal(calls[0][2].password, 'auth-code')
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('a failed connection test saves nothing', async () => {
  const { dir, store, service } = await setup({
    async testImap() { throw Object.assign(new Error('认证失败'), { status: 502, code: 'mail_failed' }) },
  })
  try {
    const result = await service('POST', '/mail-api/accounts/add', accountInput)
    assert.equal(result.status, 502)
    assert.equal(result.body.ok, false)
    assert.equal((await store.list()).length, 0)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('gmail accounts cannot be added with an authorization code', async () => {
  const { dir, store, service } = await setup()
  try {
    const result = await service('POST', '/mail-api/accounts/add', {
      ...accountInput,
      provider: 'gmail',
      email: 'me@gmail.com',
      username: 'me@gmail.com',
    })
    assert.equal(result.status, 400)
    assert.equal(result.body.error.code, 'oauth_required')
    assert.equal((await store.list()).length, 0)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('verify reports IMAP and SMTP separately', async () => {
  const { dir, service } = await setup({
    async verifyAccount() { return { imap: true, smtp: false, errors: [{ part: 'smtp', message: '登录失败' }] } },
  })
  try {
    const account = await addAccount(service)
    const result = await service('POST', '/mail-api/accounts/verify', { id: account.id })
    assert.equal(result.status, 200, JSON.stringify(result.body))
    assert.deepEqual(result.body.data, { imap: true, smtp: false, errors: [{ part: 'smtp', message: '登录失败' }] })
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('send requires explicit confirmation, a recipient and a body', async () => {
  const { dir, service } = await setup()
  try {
    const account = await addAccount(service)
    const noConfirm = await service('POST', '/mail-api/send', { id: account.id, to: 'a@b.co', text: 'hi' })
    assert.equal(noConfirm.body.error.code, 'confirm_required')
    const noRecipient = await service('POST', '/mail-api/send', { id: account.id, confirm: true, text: 'hi' })
    assert.equal(noRecipient.body.error.code, 'missing_recipient')
    const noBody = await service('POST', '/mail-api/send', { id: account.id, confirm: true, to: 'a@b.co', text: '   ' })
    assert.equal(noBody.body.error.code, 'empty_body')
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('send joins recipients and passes a plain-text message', async () => {
  const { dir, calls, service } = await setup()
  try {
    const account = await addAccount(service)
    const result = await service('POST', '/mail-api/send', {
      id: account.id, confirm: true, to: 'a@b.co, c@d.co', cc: 'e@f.co', subject: '主题', text: '正文',
    })
    assert.equal(result.status, 200)
    const sent = calls.find((call) => call[0] === 'sendMessage')[1]
    assert.equal(sent.to, 'a@b.co, c@d.co')
    assert.equal(sent.cc, 'e@f.co')
    assert.equal(sent.subject, '主题')
    assert.equal(sent.text, '正文')
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('header injection is flattened and bad reply ids are rejected', async () => {
  const { dir, calls, service } = await setup()
  try {
    const account = await addAccount(service)
    const sent = await service('POST', '/mail-api/send', {
      id: account.id, confirm: true, to: 'a@b.co', subject: 'hello\r\nBcc: evil@x.y', text: 'body',
    })
    assert.equal(sent.status, 200)
    assert.equal(calls.find((call) => call[0] === 'sendMessage')[1].subject, 'hello Bcc: evil@x.y')
    const badReply = await service('POST', '/mail-api/send', {
      id: account.id, confirm: true, to: 'a@b.co', text: 'body', inReplyTo: '<a@b.co>\r\nBcc: x@y.z',
    })
    assert.equal(badReply.body.error.code, 'bad_reply')
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('messages normalizes folder and pagination', async () => {
  const { dir, calls, service } = await setup()
  try {
    const account = await addAccount(service)
    const result = await service('POST', '/mail-api/messages', { id: account.id, offset: 40, limit: 100 })
    assert.equal(result.status, 200)
    const call = calls.find((entry) => entry[0] === 'listMessages')
    assert.equal(call[1], 'INBOX')
    assert.deepEqual(call[2], { offset: 40, limit: 60 })
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('oauth config, start and poll are exposed through the API', async () => {
  const { dir, service } = await setup()
  try {
    const status = await service('GET', '/mail-api/oauth/status', {})
    assert.equal(status.status, 200)
    assert.equal(status.body.data.clients.google.configured, false)
    const saved = await service('POST', '/mail-api/oauth/config', { provider: 'google', clientId: 'x', clientSecret: 'y' })
    assert.equal(saved.status, 200)
    const started = await service('POST', '/mail-api/oauth/start', { provider: 'google' })
    assert.equal(started.status, 200)
    assert.equal(started.body.data.state.length, 32)
    const polled = await service('POST', '/mail-api/oauth/poll', { state: started.body.data.state })
    assert.equal(polled.body.data.status, 'pending')
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('an oauth account uses an access token instead of a stored password', async () => {
  const { dir, store, calls, service } = await setup()
  try {
    const account = await store.addOAuth({
      provider: 'gmail', email: 'someone@gmail.com', username: 'someone@gmail.com',
      imap: { host: 'imap.gmail.com', port: 993, secure: true },
      smtp: { host: 'smtp.gmail.com', port: 465, secure: true },
    }, { oauth: 'google', refreshToken: 'refresh-token' })
    const result = await service('POST', '/mail-api/folders', { id: account.id })
    assert.equal(result.status, 200, JSON.stringify(result.body))
    const call = calls.find((entry) => entry[0] === 'listFolders')
    assert.equal(call[1].accessToken, 'access-token')
    assert.equal(JSON.stringify(result.body).includes('refresh-token'), false)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('an unknown route and unknown account are reported', async () => {
  const { dir, service } = await setup()
  try {
    const route = await service('POST', '/mail-api/nope', {})
    assert.equal(route.body.error.code, 'not_found')
    const account = await service('POST', '/mail-api/folders', { id: '00000000-0000-0000-0000-000000000000' })
    assert.equal(account.body.error.code, 'not_found')
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})
