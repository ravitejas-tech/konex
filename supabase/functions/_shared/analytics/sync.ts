import type { InstagramClient, InstagramMedia, TokenGrant } from './instagram.ts'
import { type AnalyticsPost, mapInstagramMedia, mapYouTubeVideo, type Metrics } from './mapping.ts'
import { isCanceled, isRateLimited, isReconnectRequired, PlatformError, RECONNECT_REQUIRED, SyncCanceledError } from './platform.ts'
import type { YouTubeClient, YouTubeVideo } from './youtube.ts'

const HOUR_MS = 60 * 60_000
const DAY_MS = 24 * HOUR_MS
export const DEFAULT_SYNC_INTERVAL_MS = DAY_MS
const INSTAGRAM_REFRESH_WINDOW_MS = 7 * DAY_MS
const INSTAGRAM_RECENT_WINDOW_MS = 30 * DAY_MS
const MAX_SYNC_ERROR_CHARS = 2000

export interface AnalyticsConnection {
  id: string
  platform: string
  account_id: string
  uploads_playlist_id: string
  access_token: string
  refresh_token: string
  token_expires_at: Date | null
}

export interface ConnectionPatch {
  access_token?: string
  token_expires_at?: Date
  last_synced_at?: Date
  last_sync_error?: string
  reconnect_required?: boolean
}

export interface StoredPost {
  id: string
  external_id: string
  posted_at: Date
  metrics: unknown
  insights_synced_at: Date | null
}

export type DatedPost = AnalyticsPost & { postedAt: Date }

export interface AnalyticsStore {
  listConnections(): Promise<AnalyticsConnection[]>
  updateConnection(id: string, patch: ConnectionPatch): Promise<void>
  postMetrics(platform: string, externalID: string): Promise<unknown>
  upsertPost(accountID: string, post: DatedPost, metrics: Metrics, syncedAt: Date): Promise<void>
  listPosts(platform: string, accountID: string): Promise<StoredPost[]>
  deletePostsExcept(platform: string, accountID: string, keep: string[]): Promise<number>
  saveInsights(id: string, metrics: Metrics | null, at: Date): Promise<void>
}

export interface PlatformSyncResult {
  platform: string
  upserted: number
  deleted: number
  insights_fetched: number
  insights_pending: boolean
  error: string
}

export interface SyncOutcome {
  result: PlatformSyncResult
  error: Error | null
}

export interface SyncOptions {
  signal?: AbortSignal
  insightsDeadline?: number
  now?: () => number
}

export interface AnalyticsClients {
  instagram: InstagramClient
  youtube: YouTubeClient
  googleClientID: string
  googleClientSecret: string
}

const UNIT_MS: Record<string, number> = { ns: 1e-6, us: 1e-3, 'µs': 1e-3, 'μs': 1e-3, ms: 1, s: 1_000, m: 60_000, h: HOUR_MS }
const DURATION_PART = /^(\d+\.?\d*|\.\d+)(ns|us|µs|μs|ms|s|m|h)/

export function parseGoDuration(raw: string): number | null {
  let rest = raw
  let sign = 1
  if (rest.startsWith('-') || rest.startsWith('+')) {
    sign = rest[0] === '-' ? -1 : 1
    rest = rest.slice(1)
  }
  if (rest === '0') return 0
  if (rest === '') return null
  let total = 0
  while (rest !== '') {
    const part = DURATION_PART.exec(rest)
    if (!part) return null
    total += Number(part[1]) * UNIT_MS[part[2]]
    rest = rest.slice(part[0].length)
  }
  return sign * total
}

export function analyticsSyncInterval(raw: string): number {
  if (raw === '') return DEFAULT_SYNC_INTERVAL_MS
  const interval = parseGoDuration(raw)
  if (interval === null) {
    console.warn(`invalid ANALYTICS_SYNC_INTERVAL "${raw}", using 24h`)
    return DEFAULT_SYNC_INTERVAL_MS
  }
  return interval
}

// The schedule checks hourly, so a sync is due once the newest sync is older than the interval minus one check.
export function syncMaxAge(intervalMs: number): number {
  return intervalMs - Math.min(intervalMs, HOUR_MS)
}

export function isSyncDue(newest: { last_synced_at: Date | null } | undefined, maxAgeMs: number, now = Date.now()): boolean {
  if (!newest) return false
  const last = newest.last_synced_at?.getTime() ?? Number.NEGATIVE_INFINITY
  return now - last >= maxAgeMs
}

const errorText = (err: unknown) => (err instanceof Error ? err.message : String(err))
const wrap = (prefix: string, err: unknown) => (isCanceled(err) ? (err as Error) : new Error(`${prefix}: ${errorText(err)}`))

function emptyResult(platform: string): PlatformSyncResult {
  return { platform, upserted: 0, deleted: 0, insights_fetched: 0, insights_pending: false, error: '' }
}

export function storedMetrics(raw: unknown): Metrics {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return {}
  const metrics: Metrics = {}
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof value !== 'number' || !Number.isInteger(value)) return {}
    metrics[key] = value
  }
  return metrics
}

const cutError = (text: string) => Array.from(text).slice(0, MAX_SYNC_ERROR_CHARS).join('')

async function failSync(store: AnalyticsStore, conn: AnalyticsConnection, result: PlatformSyncResult, err: Error): Promise<SyncOutcome> {
  result.error = err.message
  if (isCanceled(err)) return { result, error: err }
  const patch: ConnectionPatch = { last_sync_error: cutError(result.error) }
  if (isReconnectRequired(err)) patch.reconnect_required = true
  try {
    await store.updateConnection(conn.id, patch)
  } catch (saveErr) {
    console.error(`save ${conn.platform} connection: ${errorText(saveErr)}`)
  }
  return { result, error: err }
}

async function finishSync(
  store: AnalyticsStore,
  conn: AnalyticsConnection,
  result: PlatformSyncResult,
  syncErr: string,
  now: number,
): Promise<SyncOutcome> {
  try {
    await store.updateConnection(conn.id, { last_synced_at: new Date(now), last_sync_error: cutError(syncErr) })
  } catch (err) {
    return { result, error: new Error(`save ${conn.platform} connection: ${errorText(err)}`) }
  }
  return { result, error: null }
}

async function upsertPost(
  store: AnalyticsStore,
  accountID: string,
  post: AnalyticsPost,
  merge: (stored: Metrics) => Metrics,
): Promise<boolean> {
  if (!post.postedAt) {
    console.log(`skip ${post.platform} post ${post.externalID}: it has no valid publish date`)
    return false
  }
  let stored: unknown
  try {
    stored = await store.postMetrics(post.platform, post.externalID)
  } catch (err) {
    throw new Error(`find ${post.platform} post ${post.externalID}: ${errorText(err)}`)
  }
  try {
    await store.upsertPost(accountID, post as DatedPost, merge(storedMetrics(stored)), new Date())
  } catch (err) {
    throw new Error(`save ${post.platform} post ${post.externalID}: ${errorText(err)}`)
  }
  return true
}

export async function syncInstagram(
  store: AnalyticsStore,
  client: InstagramClient,
  conn: AnalyticsConnection,
  options: SyncOptions = {},
): Promise<SyncOutcome> {
  const now = options.now ?? Date.now
  const result = emptyResult('instagram')
  const fail = (err: unknown) => failSync(store, conn, result, err instanceof Error ? err : new Error(String(err)))
  let token = conn.access_token
  let syncErr = ''
  const expiresAt = conn.token_expires_at?.getTime() ?? Number.NEGATIVE_INFINITY
  if (expiresAt - now() < INSTAGRAM_REFRESH_WINDOW_MS) {
    let grant: TokenGrant | undefined
    try {
      grant = await client.refreshToken(token)
    } catch (err) {
      if (isCanceled(err)) return await fail(err)
      if (expiresAt <= now()) return await fail(new PlatformError(`${RECONNECT_REQUIRED}: ${errorText(err)}`, 'reconnect_required'))
      syncErr = `refresh instagram token: ${errorText(err)}`
    }
    if (grant) {
      token = grant.token
      try {
        await store.updateConnection(conn.id, { access_token: token, token_expires_at: new Date(now() + grant.expiresInMs) })
      } catch (err) {
        return await fail(new Error(`save refreshed instagram token: ${errorText(err)}`))
      }
    }
  }

  const accountID = conn.account_id
  let media: InstagramMedia[]
  try {
    media = await client.allMedia(accountID, token)
  } catch (err) {
    return await fail(err)
  }
  const listed: string[] = []
  for (const m of media) {
    listed.push(m.id)
    const post = mapInstagramMedia(m)
    try {
      const saved = await upsertPost(store, accountID, post, (stored) => {
        delete stored.likes
        delete stored.comments
        return { ...stored, ...post.metrics }
      })
      if (saved) result.upserted++
    } catch (err) {
      return await fail(err)
    }
  }
  try {
    result.deleted = await store.deletePostsExcept('instagram', accountID, listed)
  } catch (err) {
    return await fail(wrap('delete instagram posts', err))
  }

  let posts: StoredPost[]
  try {
    posts = await store.listPosts('instagram', accountID)
  } catch (err) {
    return await fail(wrap('list instagram posts', err))
  }
  const recentSince = now() - INSTAGRAM_RECENT_WINDOW_MS
  const isRecent = (post: StoredPost) => post.posted_at.getTime() > recentSince
  posts = [...posts].sort((a, b) => Number(isRecent(b)) - Number(isRecent(a)))

  let insightsErr = ''
  for (const post of posts) {
    if (options.insightsDeadline !== undefined && now() > options.insightsDeadline) {
      result.insights_pending = true
      break
    }
    let insights: Metrics | null = null
    let callErr: unknown = null
    try {
      insights = await client.insights(post.external_id, token)
    } catch (err) {
      callErr = err
    }
    if (isRateLimited(callErr)) {
      result.insights_pending = true
      break
    }
    if (options.signal?.aborted || isCanceled(callErr)) return await fail(new SyncCanceledError())
    if (isReconnectRequired(callErr)) return await fail(callErr)
    if (callErr !== null) insightsErr = errorText(callErr)
    try {
      await store.saveInsights(post.id, insights ? { ...storedMetrics(post.metrics), ...insights } : null, new Date(now()))
    } catch (err) {
      return await fail(wrap(`save insights of post ${post.external_id}`, err))
    }
    if (insights) result.insights_fetched++
  }
  // Some posts never return insights (for example, posts older than the business account), so only a total failure is an error.
  if (insightsErr !== '' && result.insights_fetched === 0 && syncErr === '') syncErr = insightsErr
  result.error = syncErr
  return await finishSync(store, conn, result, syncErr, now())
}

export async function syncYouTube(
  store: AnalyticsStore,
  client: YouTubeClient,
  conn: AnalyticsConnection,
  clientID: string,
  clientSecret: string,
  options: SyncOptions = {},
): Promise<SyncOutcome> {
  const now = options.now ?? Date.now
  const result = emptyResult('youtube')
  const fail = (err: unknown) => failSync(store, conn, result, err instanceof Error ? err : new Error(String(err)))
  let videos: YouTubeVideo[]
  try {
    const token = await client.accessToken(clientID, clientSecret, conn.refresh_token)
    const ids = await client.allUploadIDs(token, conn.uploads_playlist_id)
    videos = await client.videos(token, ids.filter((id) => id !== ''))
  } catch (err) {
    return await fail(err)
  }
  const accountID = conn.account_id
  const kept: string[] = []
  for (const video of videos) {
    const post = mapYouTubeVideo(video)
    if (!post) continue
    kept.push(post.externalID)
    try {
      if (await upsertPost(store, accountID, post, () => post.metrics)) result.upserted++
    } catch (err) {
      return await fail(err)
    }
  }
  try {
    result.deleted = await store.deletePostsExcept('youtube', accountID, kept)
  } catch (err) {
    return await fail(wrap('delete youtube posts', err))
  }
  return await finishSync(store, conn, result, '', now())
}

// One platform failing never blocks the other; a stopped run leaves the platforms it has not reached untouched.
export async function syncConnections(
  store: AnalyticsStore,
  clients: AnalyticsClients,
  options: SyncOptions = {},
): Promise<PlatformSyncResult[]> {
  let conns: AnalyticsConnection[]
  try {
    conns = await store.listConnections()
  } catch (err) {
    throw new Error(`list analytics connections: ${errorText(err)}`)
  }
  const results: PlatformSyncResult[] = []
  for (const conn of conns) {
    if (options.signal?.aborted) break
    let outcome: SyncOutcome
    if (conn.platform === 'instagram') outcome = await syncInstagram(store, clients.instagram, conn, options)
    else if (conn.platform === 'youtube') {
      outcome = await syncYouTube(store, clients.youtube, conn, clients.googleClientID, clients.googleClientSecret, options)
    } else continue
    if (outcome.error) console.log(`${outcome.result.platform} analytics sync failed: ${outcome.error.message}`)
    results.push(outcome.result)
  }
  return results
}
