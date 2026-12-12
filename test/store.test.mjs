import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { AccountStore, normalizeAccount } from '../src/host/store.js'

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

const base = {
  provider: '163',
  email: 'someone@example.com',
  label: '测试邮箱',
  username: 'someone@example.com',
  password: 'auth-code',
  imap: { host: 'imap.163.com', port: 993, secure: true },
  smtp: { host: 'smtp.163.com', port: 465, secure: true },
  rejectUnauthorized: true,
}

async function makeStore() {
  const dir = await mkdtemp(join(tmpdir(), 'dsh-mail-store-'))
  const credentials = fakeCredentials()
  const store = new AccountStore({ dir, credentials })
  return { dir, credentials, store }
}

test('adds an account and keeps the secret out of accounts.json', async () => {
  const { dir, store, credentials } = await makeStore()
  try {
    const account = await store.add(normalizeAccount(base), base.password)
    assert.equal(account.email, 'someone@example.com')
    assert.equal(account.password, undefined)
    assert.equal(credentials.records.size, 1)
    assert.equal(await store.secret(account.id), 'auth-code')
    const raw = await readFile(join(dir, 'accounts.json'), 'utf8')
    assert.equal(raw.includes('auth-code'), false)
    assert.equal(JSON.parse(raw).accounts.length, 1)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('credential record keys satisfy the DSH credential key grammar', () => {
  const credentials = fakeCredentials()
  const store = new AccountStore({ dir: join(tmpdir(), 'dsh-mail-key-check'), credentials })
  const key = store.key('1b6472fe-101e-4689-ab10-ebf4a8e4af6c')
  assert.equal(key, 'dsh-mail/id-1b6472fe-101e-4689-ab10-ebf4a8e4af6c')
  assert.match(key, /^[a-z][a-z0-9-]*\/[a-z][a-z0-9-]*$/)
  assert.throws(() => store.key('bad/id'), /凭据 key 段/)
})

test('removes the account and its credential record', async () => {
  const { dir, store, credentials } = await makeStore()
  try {
    const account = await store.add(normalizeAccount(base), base.password)
    await store.remove(account.id)
    assert.equal((await store.list()).length, 0)
    assert.equal(credentials.records.size, 0)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('reports a missing credential instead of an empty password', async () => {
  const { dir, store, credentials } = await makeStore()
  try {
    const account = await store.add(normalizeAccount(base), base.password)
    credentials.records.clear()
    await assert.rejects(() => store.secret(account.id), /授权码不在凭据库/)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('adds an oauth account without a password and stores its refresh token', async () => {
  const { dir, store, credentials } = await makeStore()
  try {
    const account = await store.addOAuth({
      provider: 'outlook', email: 'someone@outlook.com', username: 'someone@outlook.com',
      imap: { host: 'outlook.office365.com', port: 993, secure: true },
      smtp: { host: 'smtp-mail.outlook.com', port: 587, secure: false },
    }, { oauth: 'microsoft', refreshToken: 'refresh-token' })
    assert.equal(account.oauth, 'microsoft')
    assert.equal(account.provider, 'outlook')
    assert.equal(account.password, undefined)
    assert.equal(credentials.records.size, 1)
    assert.equal(await store.refreshToken(account.id), 'refresh-token')
    await assert.rejects(() => store.secret(account.id), /网页登录/)
    await store.updateRefreshToken(account.id, 'next-token')
    assert.equal(await store.refreshToken(account.id), 'next-token')
    const raw = await readFile(join(dir, 'accounts.json'), 'utf8')
    assert.equal(raw.includes('refresh-token'), false)
    assert.equal(JSON.parse(raw).accounts[0].oauth, 'microsoft')
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('rejects an oauth account without a provider or refresh token', async () => {
  const { dir, store } = await makeStore()
  try {
    await assert.rejects(() => store.addOAuth(base, { oauth: 'google', refreshToken: '' }), /可续期授权/)
    await assert.rejects(() => store.addOAuth(base, { oauth: 'other', refreshToken: 'x' }), /网页登录服务商/)
    await assert.rejects(() => store.refreshToken('missing'), /网页登录授权不在凭据库/)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('normalizes custom accounts and rejects bad input', () => {
  const custom = normalizeAccount({
    provider: 'custom', email: 'A@B.CO', username: '', label: '',
    imap: { host: 'mail.example.com', port: '993' },
    smtp: { host: 'smtp.example.com', port: 587, secure: false },
  })
  assert.equal(custom.email, 'a@b.co')
  assert.equal(custom.username, 'a@b.co')
  assert.equal(custom.imap.secure, true)
  assert.equal(custom.smtp.secure, false)
  assert.throws(() => normalizeAccount({ ...base, email: 'not-an-email' }), /邮箱地址/)
  assert.throws(() => normalizeAccount({ ...base, imap: { host: 'bad host', port: 993 } }), /IMAP 服务器/)
  assert.throws(() => normalizeAccount({ ...base, smtp: { host: 'smtp.163.com', port: 0 } }), /SMTP 端口/)
})
