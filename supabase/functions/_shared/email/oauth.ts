import { env, functionsURL } from '../env.ts'

export const GMAIL_TOKEN_ENDPOINT = 'https://oauth2.googleapis.com/token'
export const GMAIL_OAUTH_STATE_TTL_MS = 10 * 60 * 1000
export const GMAIL_SCOPES = 'openid email https://www.googleapis.com/auth/gmail.send'

export interface GmailToken {
  access_token: string
  refresh_token: string
}

export function gmailRedirectURI(): string {
  return env('GMAIL_REDIRECT_URI') || `${functionsURL()}/api/senders/gmail/callback`
}

export function randomOAuthStateID(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32))
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
}

export function gmailAuthURL(clientId: string, redirectURI: string, state: string): string {
  const params = new URLSearchParams([
    ['access_type', 'offline'],
    ['client_id', clientId],
    ['prompt', 'consent'],
    ['redirect_uri', redirectURI],
    ['response_type', 'code'],
    ['scope', GMAIL_SCOPES],
    ['state', state],
  ])
  return `https://accounts.google.com/o/oauth2/v2/auth?${params}`
}

export async function exchangeGmailCode(code: string): Promise<GmailToken> {
  const response = await fetch(GMAIL_TOKEN_ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id: env('GMAIL_CLIENT_ID'),
      client_secret: env('GMAIL_CLIENT_SECRET'),
      redirect_uri: gmailRedirectURI(),
      grant_type: 'authorization_code',
    }),
    signal: AbortSignal.timeout(15_000),
  })
  if (response.status !== 200) {
    await response.body?.cancel()
    throw new Error(`Google token exchange returned HTTP ${response.status}`)
  }
  const token = await response.json()
  if (typeof token?.access_token !== 'string' || token.access_token === '') {
    throw new Error('Google token response did not include an access token')
  }
  return { access_token: token.access_token, refresh_token: typeof token.refresh_token === 'string' ? token.refresh_token : '' }
}

export async function getGoogleAccountEmail(accessToken: string): Promise<string> {
  const response = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
    headers: { Authorization: `Bearer ${accessToken}` },
    signal: AbortSignal.timeout(10_000),
  })
  if (response.status !== 200) {
    await response.body?.cancel()
    throw new Error(`Google userinfo request returned HTTP ${response.status}`)
  }
  const profile = await response.json()
  if (profile?.email_verified !== true || typeof profile?.email !== 'string') return ''
  return profile.email
}

export async function revokeGoogleToken(token: string): Promise<void> {
  const response = await fetch('https://oauth2.googleapis.com/revoke', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ token }),
    signal: AbortSignal.timeout(10_000),
  })
  await response.body?.cancel()
  if (response.status !== 200 && response.status !== 400) {
    throw new Error(`Google token revocation returned HTTP ${response.status}`)
  }
}
