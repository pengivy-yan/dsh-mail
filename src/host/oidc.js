import { createPublicKey, verify } from 'node:crypto'

const IDENTITIES = {
  google: {
    endpoint: 'https://www.googleapis.com/oauth2/v3/certs',
    issuers: ['https://accounts.google.com', 'accounts.google.com'],
  },
  microsoft: {
    endpoint: 'https://login.microsoftonline.com/consumers/discovery/v2.0/keys',
    issuers: ['https://login.microsoftonline.com/9188040d-6c67-4c5b-b112-36a304b66dad/v2.0'],
  },
}

const EMAIL_RE = /^[^\s@<>()",;:]+@[^\s@<>()",;:]+\.[^\s@<>()",;:]+$/

function emailAddress(value) {
  if (typeof value !== 'string') throw new Error('No usable mailbox address')
  const email = value.trim().toLowerCase()
  if (email.length > 254 || !EMAIL_RE.test(email)) throw new Error('No usable mailbox address')
  return email
}

function parse(part) {
  return JSON.parse(Buffer.from(part, 'base64url').toString('utf8'))
}

export function emailFromSignedToken(provider, raw, audience, nonce, keys, now = Date.now() / 1000) {
  if (provider !== 'google' && provider !== 'microsoft') throw new Error('Unknown identity provider')
  const parts = String(raw).split('.')
  if (raw.length > 24576 || parts.length !== 3 || parts.some((part) => !part || !/^[-_a-zA-Z0-9]+$/.test(part))) {
    throw new Error('Invalid token format')
  }
  const header = parse(parts[0])
  const claims = parse(parts[1])
  const jwk = keys.find((key) => (
    typeof header.kid === 'string'
    && key.kid === header.kid
    && key.kty === 'RSA'
    && (!key.use || key.use === 'sig')
    && (!key.alg || key.alg === 'RS256')
  ))
  if (header.alg !== 'RS256' || !jwk || !verify(
    'RSA-SHA256',
    Buffer.from(`${parts[0]}.${parts[1]}`),
    createPublicKey({ key: jwk, format: 'jwk' }),
    Buffer.from(parts[2], 'base64url'),
  )) {
    throw new Error('Invalid identity signature')
  }
  if (!IDENTITIES[provider].issuers.includes(String(claims.iss))
    || claims.aud !== audience
    || (claims.azp !== undefined && claims.azp !== audience)
    || claims.nonce !== nonce
    || typeof claims.exp !== 'number' || claims.exp < now - 60
    || typeof claims.iat !== 'number' || claims.iat > now + 60
    || (claims.nbf !== undefined && (typeof claims.nbf !== 'number' || claims.nbf > now + 60))
    || typeof claims.sub !== 'string' || !claims.sub) {
    throw new Error('Invalid identity claims')
  }
  if (provider === 'google') {
    if (claims.email_verified !== true) throw new Error('Email not verified')
    return emailAddress(claims.email)
  }
  for (const name of [claims.preferred_username, claims.email]) {
    try { return emailAddress(name) } catch {}
  }
  throw new Error('No usable mailbox address')
}

export async function identityFromResponse(provider, raw, audience, nonce) {
  const response = await fetch(IDENTITIES[provider].endpoint, {
    signal: AbortSignal.timeout(12_000),
    redirect: 'error',
  })
  if (!response.ok) throw new Error('Identity keys unavailable')
  const data = await response.json()
  if (!Array.isArray(data?.keys)) throw new Error('Identity keys invalid')
  return emailFromSignedToken(provider, raw, audience, nonce, data.keys)
}
