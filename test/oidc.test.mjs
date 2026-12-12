import assert from 'node:assert/strict'
import { generateKeyPairSync, sign } from 'node:crypto'
import { test } from 'node:test'
import { emailFromSignedToken } from '../src/host/oidc.js'

const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'test-key', use: 'sig', alg: 'RS256' }
const MICROSOFT_ISSUER = 'https://login.microsoftonline.com/9188040d-6c67-4c5b-b112-36a304b66dad/v2.0'

function token(claims, { kid = 'test-key', alg = 'RS256' } = {}) {
  const header = Buffer.from(JSON.stringify({ alg, kid, typ: 'JWT' })).toString('base64url')
  const payload = Buffer.from(JSON.stringify(claims)).toString('base64url')
  const signature = sign('RSA-SHA256', Buffer.from(`${header}.${payload}`), privateKey).toString('base64url')
  return `${header}.${payload}.${signature}`
}

function claims(overrides = {}) {
  const now = Math.floor(Date.now() / 1000)
  return {
    iss: 'https://accounts.google.com',
    aud: 'client-id',
    nonce: 'nonce-value',
    sub: '1234567890',
    email: 'User@Example.com',
    email_verified: true,
    iat: now - 10,
    exp: now + 300,
    ...overrides,
  }
}

test('verifies a Google ID token and normalizes the address', () => {
  const email = emailFromSignedToken('google', token(claims()), 'client-id', 'nonce-value', [jwk])
  assert.equal(email, 'user@example.com')
})

test('verifies a Microsoft ID token from preferred_username', () => {
  const email = emailFromSignedToken('microsoft', token(claims({
    iss: MICROSOFT_ISSUER,
    email: undefined,
    preferred_username: 'someone@outlook.com',
  })), 'client-id', 'nonce-value', [jwk])
  assert.equal(email, 'someone@outlook.com')
})

test('rejects a wrong nonce, audience, signature, algorithm or expiry', () => {
  const valid = token(claims())
  assert.throws(() => emailFromSignedToken('google', valid, 'client-id', 'other-nonce', [jwk]), /claims/)
  assert.throws(() => emailFromSignedToken('google', valid, 'other-client', 'nonce-value', [jwk]), /claims/)
  assert.throws(() => emailFromSignedToken('google', valid, 'client-id', 'nonce-value', [{ ...jwk, kid: 'other' }]), /signature/)
  assert.throws(() => emailFromSignedToken('google', token(claims(), { alg: 'HS256' }), 'client-id', 'nonce-value', [jwk]), /signature/)
  assert.throws(() => emailFromSignedToken('google', token(claims({ exp: 1 })), 'client-id', 'nonce-value', [jwk]), /claims/)
})

test('rejects unverified Google email and malformed tokens', () => {
  assert.throws(() => emailFromSignedToken('google', token(claims({ email_verified: false })), 'client-id', 'nonce-value', [jwk]), /verified/)
  assert.throws(() => emailFromSignedToken('google', 'not-a-token', 'client-id', 'nonce-value', [jwk]), /format/)
  assert.throws(() => emailFromSignedToken('google', token(claims({ email: 'not-an-email' })), 'client-id', 'nonce-value', [jwk]), /address/)
})
