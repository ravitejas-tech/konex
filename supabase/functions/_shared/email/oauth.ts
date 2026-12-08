import { env, functionsURL } from '../env.ts'

export const GMAIL_TOKEN_ENDPOINT = 'https://oauth2.googleapis.com/token'
export const GMAIL_OAUTH_STATE_TTL_MS = 10 * 60 * 1000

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
    ['scope', 'https://mail.google.com/'],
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

export async function getGmailProfileEmail(accessToken: string): Promise<string> {
  const response = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/profile', {
    headers: { Authorization: `Bearer ${accessToken}` },
    signal: AbortSignal.timeout(10_000),
  })
  if (response.status !== 200) {
    await response.body?.cancel()
    throw new Error(`Gmail profile request returned HTTP ${response.status}`)
  }
  const profile = await response.json()
  return typeof profile?.emailAddress === 'string' ? profile.emailAddress : ''
}

export async function testGmailRefreshToken(clientId: string, clientSecret: string, refreshToken: string): Promise<number> {
  const response = await fetch(GMAIL_TOKEN_ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: refreshToken,
      grant_type: 'refresh_token',
    }),
    signal: AbortSignal.timeout(10_000),
  })
  await response.body?.cancel()
  return response.status
}
