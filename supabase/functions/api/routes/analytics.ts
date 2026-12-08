import { type Context, Hono } from 'hono'
import { type AppEnv, assertAdmin, assertModule, currentUser, requireAuth } from '../../_shared/auth.ts'
import { requireCronSecret, runInBackground } from '../../_shared/cron.ts'
import { frontendURL } from '../../_shared/env.ts'
import { pbDate } from '../../_shared/format.ts'
import { conflict, internal, unavailable } from '../../_shared/http.ts'
import { analyticsSyncRunning, beginAnalyticsSync, endAnalyticsSync, stopAnalyticsSync } from '../../_shared/analytics/lock.ts'
import {
  type AnalyticsPlatform,
  connectInstagram,
  type ConnectResult,
  connectYouTube,
  consentURL,
  consumeOAuthState,
  createOAuthState,
  type OAuthApp,
  oauthAppFor,
  oauthConfigured,
  saveConnection,
} from '../../_shared/analytics/oauth.ts'
import { runLockedAnalyticsSync, runScheduledAnalyticsSync } from '../../_shared/analytics/runner.ts'
import { connectionStatuses } from '../../_shared/analytics/store.ts'

const SYNC_STOP_TIMEOUT_MS = 10_000

const NOT_CONFIGURED: Record<AnalyticsPlatform, string> = {
  instagram: 'Instagram is not configured on the server (INSTAGRAM_APP_ID, INSTAGRAM_APP_SECRET).',
  youtube: 'YouTube is not configured on the server (GMAIL_CLIENT_ID, GMAIL_CLIENT_SECRET).',
}

const START_FAILED: Record<AnalyticsPlatform, string> = {
  instagram: 'Could not start Instagram OAuth.',
  youtube: 'Could not start YouTube OAuth.',
}

const CONNECTORS: Record<AnalyticsPlatform, (app: OAuthApp, code: string) => Promise<ConnectResult | string>> = {
  instagram: (app, code) => connectInstagram(app, code),
  youtube: (app, code) => connectYouTube(app, code),
}

function startSyncInBackground(runID: string) {
  runInBackground('analytics sync', () => runLockedAnalyticsSync(runID))
}

async function startOAuth(c: Context<AppEnv>, platform: AnalyticsPlatform) {
  const user = assertAdmin(currentUser(c))
  const app = oauthAppFor(platform)
  if (!oauthConfigured(app)) throw unavailable(NOT_CONFIGURED[platform])
  let state: string
  try {
    state = await createOAuthState(platform, user.username)
  } catch (err) {
    throw internal(START_FAILED[platform], err)
  }
  return c.json({ url: consentURL(platform, app, state) })
}

async function finishOAuth(c: Context<AppEnv>, platform: AnalyticsPlatform) {
  const redirect = (result: string) => c.redirect(`${frontendURL()}/analytics?${platform}_${result}`, 302)
  if ((c.req.query('error') ?? '') !== '') return redirect('error=oauth_denied')
  const code = c.req.query('code') ?? ''
  const state = c.req.query('state') ?? ''
  if (code === '' || state === '') return redirect('error=missing_params')
  let valid: boolean
  try {
    valid = await consumeOAuthState(platform, state)
  } catch (err) {
    throw internal('Could not consume analytics OAuth state.', err)
  }
  if (!valid) return redirect('error=invalid_state')

  // The admin has already consented, so a running sync gives way; the sync started below covers every platform again.
  await stopAnalyticsSync(SYNC_STOP_TIMEOUT_MS)
  const runID = await beginAnalyticsSync()
  if (!runID) return redirect('error=sync_running')
  const connected = await CONNECTORS[platform](oauthAppFor(platform), code)
  if (typeof connected === 'string') {
    await endAnalyticsSync(runID)
    return redirect(`error=${connected}`)
  }
  try {
    await saveConnection(connected)
  } catch (err) {
    console.error('Could not save the analytics connection.', platform, err instanceof Error ? err.message : err)
    await endAnalyticsSync(runID)
    return redirect('error=save_failed')
  }
  startSyncInBackground(runID)
  return redirect('connected=true')
}

export const analytics = new Hono<AppEnv>({ strict: false })

analytics.get('/api/analytics/instagram/connect', requireAuth, (c) => startOAuth(c, 'instagram'))
analytics.get('/api/analytics/instagram/callback', (c) => finishOAuth(c, 'instagram'))
analytics.get('/api/analytics/youtube/connect', requireAuth, (c) => startOAuth(c, 'youtube'))
analytics.get('/api/analytics/youtube/callback', (c) => finishOAuth(c, 'youtube'))

analytics.get('/api/analytics/status', requireAuth, async (c) => {
  assertModule(c.get('user'), 'analytics')
  let rows
  try {
    rows = await connectionStatuses()
  } catch (err) {
    throw internal('Could not load the analytics connections.', err)
  }
  const platforms = (['instagram', 'youtube'] as const).map((platform) => {
    const conn = rows.find((row) => row.platform === platform)
    return {
      platform,
      configured: oauthConfigured(oauthAppFor(platform)),
      connected: conn ? conn.account_id !== '' : false,
      account_name: conn?.account_name ?? '',
      last_synced_at: pbDate(conn?.last_synced_at ?? null),
      last_sync_error: conn?.last_sync_error ?? '',
      reconnect_required: conn?.reconnect_required ?? false,
    }
  })
  return c.json({ running: await analyticsSyncRunning(), platforms })
})

analytics.post('/api/analytics/sync', requireAuth, async (c) => {
  assertModule(c.get('user'), 'analytics')
  let runID: string | null
  try {
    runID = await beginAnalyticsSync()
  } catch (err) {
    throw internal('Could not start the analytics sync.', err)
  }
  if (!runID) throw conflict('An analytics sync is already running.')
  startSyncInBackground(runID)
  return c.json({ started: true }, 202)
})

analytics.post('/api/internal/cron/analytics-sync', requireCronSecret, (c) => {
  runInBackground('scheduled analytics sync', runScheduledAnalyticsSync)
  return c.json({ ok: true }, 202)
})
