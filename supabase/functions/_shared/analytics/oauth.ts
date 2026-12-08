import { sql } from '../db.ts'
import { env, functionsURL } from '../env.ts'
import { InstagramClient } from './instagram.ts'
import { isNoYouTubeChannel } from './platform.ts'
import { purgeOtherAccountPosts } from './store.ts'
import { YouTubeClient } from './youtube.ts'

export type AnalyticsPlatform = 'instagram' | 'youtube'

const STATE_LIFETIME_MS = 10 * 60_000

export interface OAuthApp {
  clientID: string
  clientSecret: string
  redirectURI: string
}

export function oauthAppFor(platform: AnalyticsPlatform): OAuthApp {
  const app = platform === 'instagram'
    ? { clientID: env('INSTAGRAM_APP_ID'), clientSecret: env('INSTAGRAM_APP_SECRET'), redirectURI: env('INSTAGRAM_REDIRECT_URI') }
    : { clientID: env('GMAIL_CLIENT_ID'), clientSecret: env('GMAIL_CLIENT_SECRET'), redirectURI: env('YOUTUBE_REDIRECT_URI') }
  if (app.redirectURI === '') app.redirectURI = `${functionsURL()}/api/analytics/${platform}/callback`
  return app
}

export const oauthConfigured = (app: OAuthApp) => app.clientID !== '' && app.clientSecret !== ''

export function consentURL(platform: AnalyticsPlatform, app: OAuthApp, state: string): string {
  if (platform === 'instagram') {
    const params = new URLSearchParams({
      client_id: app.clientID,
      redirect_uri: app.redirectURI,
      response_type: 'code',
      scope: 'instagram_business_basic,instagram_business_manage_insights',
      state,
    })
    return `https://www.instagram.com/oauth/authorize?${params}`
  }
  const params = new URLSearchParams({
    access_type: 'offline',
    client_id: app.clientID,
    prompt: 'consent',
    redirect_uri: app.redirectURI,
    response_type: 'code',
    scope: 'https://www.googleapis.com/auth/youtube.readonly',
    state,
  })
  return `https://accounts.google.com/o/oauth2/v2/auth?${params}`
}

export function randomStateKey(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) => b.toString(16).padStart(2, '0')).join('')
}

export async function createOAuthState(platform: AnalyticsPlatform, username: string): Promise<string> {
  const key = randomStateKey()
  const expiresAt = new Date(Date.now() + STATE_LIFETIME_MS).toISOString()
  await sql`
    insert into public.analytics_oauth_states (state_key, platform, username, expires_at)
    values (${key}, ${platform}, ${username}, ${expiresAt})
  `
  return key
}

export async function consumeOAuthState(platform: AnalyticsPlatform, key: string): Promise<boolean> {
  const rows = await sql<{ expires_at: string }[]>`
    delete from public.analytics_oauth_states where state_key = ${key} and platform = ${platform}
    returning expires_at
  `
  if (rows.length === 0) return false
  const expiresAt = Date.parse(rows[0].expires_at)
  return !Number.isNaN(expiresAt) && Date.now() <= expiresAt
}

export type ConnectResult =
  | { platform: 'instagram'; accountID: string; accountName: string; accessToken: string; tokenExpiresAt: Date }
  | { platform: 'youtube'; accountID: string; accountName: string; uploadsPlaylistID: string; refreshToken: string }

export async function connectInstagram(app: OAuthApp, code: string, client = new InstagramClient()): Promise<ConnectResult | string> {
  let grant
  try {
    const shortToken = await client.exchangeCode(code, app.clientID, app.clientSecret, app.redirectURI)
    grant = await client.longLivedToken(shortToken, app.clientSecret)
  } catch {
    return 'token_exchange_failed'
  }
  try {
    const account = await client.account(grant.token)
    return {
      platform: 'instagram',
      accountID: account.userID,
      accountName: account.username,
      accessToken: grant.token,
      tokenExpiresAt: new Date(Date.now() + grant.expiresInMs),
    }
  } catch {
    return 'profile_failed'
  }
}

export async function connectYouTube(app: OAuthApp, code: string, client = new YouTubeClient()): Promise<ConnectResult | string> {
  let tokens
  try {
    tokens = await client.exchangeCode(code, app.clientID, app.clientSecret, app.redirectURI)
  } catch {
    return 'token_exchange_failed'
  }
  try {
    const channel = await client.channel(tokens.accessToken)
    return {
      platform: 'youtube',
      accountID: channel.id,
      accountName: channel.title,
      uploadsPlaylistID: channel.uploadsPlaylistID,
      refreshToken: tokens.refreshToken,
    }
  } catch (err) {
    return isNoYouTubeChannel(err) ? 'no_channel' : 'profile_failed'
  }
}

export async function saveConnection(conn: ConnectResult): Promise<void> {
  await sql.begin(async (tx) => {
    if (conn.platform === 'instagram') {
      await tx`
        insert into public.analytics_connections
          (platform, account_id, account_name, access_token, token_expires_at, reconnect_required, last_sync_error)
        values ('instagram', ${conn.accountID}, ${conn.accountName}, ${conn.accessToken}, ${conn.tokenExpiresAt}, false, '')
        on conflict (platform) do update set
          account_id = excluded.account_id, account_name = excluded.account_name, access_token = excluded.access_token,
          token_expires_at = excluded.token_expires_at, reconnect_required = false, last_sync_error = ''
      `
    } else {
      await tx`
        insert into public.analytics_connections
          (platform, account_id, account_name, uploads_playlist_id, refresh_token, reconnect_required, last_sync_error)
        values ('youtube', ${conn.accountID}, ${conn.accountName}, ${conn.uploadsPlaylistID}, ${conn.refreshToken}, false, '')
        on conflict (platform) do update set
          account_id = excluded.account_id, account_name = excluded.account_name, uploads_playlist_id = excluded.uploads_playlist_id,
          refresh_token = excluded.refresh_token, reconnect_required = false, last_sync_error = ''
      `
    }
    await purgeOtherAccountPosts(tx, conn.platform, conn.accountID)
  })
}
