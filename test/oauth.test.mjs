import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createOAuthFlow } from '../src/host/oauth.js'

function setup() {
  const added = []
  return {
    added,
    clients: {
      async get(provider) {
        return { clientId: `${provider}-client`, clientSecret: provider === 'google' ? 'secret' : undefined }
      },
    },
    store: {
      async addOAuth(profile, token) { added.push({ profile, token }); return { id: 'account-1', ...profile } },
    },
    mail: { async testImap() { return { folders: 1 } } },
    auth: { prime() {}, forget() {} },
  }
}

test('builds a Google authorization URL with PKCE and offline consent', async () => {
  const { clients, store, mail, auth } = setup()
  const flow = createOAuthFlow({ store, clients, mail, auth })
  try {
    const result = await flow.start('google')
    const url = new URL(result.url)
    assert.equal(url.origin, 'https://accounts.google.com')
    assert.equal(url.searchParams.get('client_id'), 'google-client')
    assert.equal(url.searchParams.get('state'), result.state)
    assert.equal(url.searchParams.get('response_type'), 'code')
    assert.equal(url.searchParams.get('code_challenge_method'), 'S256')
    assert.match(url.searchParams.get('code_challenge'), /^[-_a-zA-Z0-9]{43}$/)
    assert.equal(url.searchParams.get('nonce').length, 43)
    assert.equal(url.searchParams.get('access_type'), 'offline')
    assert.equal(url.searchParams.get('prompt'), 'consent')
    assert.match(url.searchParams.get('scope'), /mail\.google\.com/)
    assert.match(result.redirect, /^http:\/\/127\.0\.0\.1:\d+\/oauth\/callback$/)
  } finally {
    flow.dispose()
  }
})

test('builds a Microsoft consumers URL and localhost callback', async () => {
  const { clients, store, mail, auth } = setup()
  const flow = createOAuthFlow({ store, clients, mail, auth })
  try {
    const result = await flow.start('microsoft')
    const url = new URL(result.url)
    assert.equal(url.host, 'login.microsoftonline.com')
    assert.match(url.pathname, /^\/consumers\/oauth2\/v2\.0\/authorize$/)
    assert.match(url.searchParams.get('scope'), /IMAP\.AccessAsUser\.All/)
    assert.match(url.searchParams.get('scope'), /SMTP\.Send/)
    assert.equal(url.searchParams.get('prompt'), 'select_account')
    assert.match(result.redirect, /^http:\/\/localhost:\d+\/oauth\/callback$/)
  } finally {
    flow.dispose()
  }
})

test('rejects unknown or expired states and unconfigured providers', async () => {
  const { clients, store, mail, auth } = setup()
  const flow = createOAuthFlow({ store, clients, mail, auth })
  try {
    await assert.rejects(() => flow.start('yahoo'), /不支持的网页登录服务商/)
    assert.throws(() => flow.poll('short'), /登录状态不正确/)
    assert.throws(() => flow.poll('a'.repeat(32)), /登录会话不存在/)
  } finally {
    flow.dispose()
  }
})

test('handles a denied callback and reports it through poll', async () => {
  const { clients, store, mail, auth } = setup()
  const flow = createOAuthFlow({ store, clients, mail, auth })
  try {
    const result = await flow.start('google')
    const response = await fetch(`${result.redirect}?error=access_denied&state=${encodeURIComponent(result.state)}`)
    assert.equal(response.status, 400)
    const polled = flow.poll(result.state)
    assert.equal(polled.status, 'error')
    assert.match(polled.message, /授权已取消/)
  } finally {
    flow.dispose()
  }
})

test('does not accept a callback with the wrong state', async () => {
  const { clients, store, mail, auth } = setup()
  const flow = createOAuthFlow({ store, clients, mail, auth })
  try {
    const result = await flow.start('google')
    const response = await fetch(`${result.redirect}?code=abc&state=${'x'.repeat(43)}`)
    assert.equal(response.status, 400)
    const polled = flow.poll(result.state)
    assert.equal(polled.status, 'error')
    assert.match(polled.message, /授权状态不匹配/)
  } finally {
    flow.dispose()
  }
})

test('dispose closes pending callback servers', async () => {
  const { clients, store, mail, auth } = setup()
  const flow = createOAuthFlow({ store, clients, mail, auth })
  const result = await flow.start('google')
  flow.dispose()
  await assert.rejects(() => fetch(result.redirect), /fetch failed|ECONNREFUSED/)
  assert.throws(() => flow.poll(result.state), /登录会话不存在/)
})
