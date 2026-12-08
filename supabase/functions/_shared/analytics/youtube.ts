import {
  decodeJSON,
  type Fetch,
  list,
  NO_YOUTUBE_CHANNEL,
  object,
  PlatformError,
  platformFetch,
  RATE_LIMITED,
  readBody,
  RECONNECT_REQUIRED,
  text,
} from './platform.ts'

export const YOUTUBE_API_BASE = 'https://www.googleapis.com/youtube/v3'
export const YOUTUBE_TOKEN_URL = 'https://oauth2.googleapis.com/token'
const VIDEO_BATCH_SIZE = 50
const THUMBNAIL_SIZES = ['maxres', 'standard', 'high', 'medium', 'default']

export interface YouTubeChannel {
  id: string
  title: string
  uploadsPlaylistID: string
}

export interface YouTubeVideo {
  id: string
  title: string
  description: string
  publishedAt: string
  duration: string
  privacyStatus: string
  liveBroadcastContent: string
  thumbnailURL: string
  viewCount: number | null
  likeCount: number | null
  commentCount: number | null
}

export interface YouTubeClientOptions {
  apiBase?: string
  tokenURL?: string
  fetch?: Fetch
  signal?: AbortSignal
}

export function parseCount(value: unknown): number | null {
  if (typeof value !== 'string' || !/^[+-]?\d+$/.test(value)) return null
  const n = Number(value)
  return Number.isSafeInteger(n) ? n : null
}

export function youtubeError(status: number, body: string): PlatformError {
  let oauth = ''
  let message = ''
  let reason = ''
  try {
    const error = object(JSON.parse(body)).error
    if (typeof error === 'string') oauth = error
    else {
      const api = object(error)
      message = text(api.message)
      reason = text(object(list(api.errors)[0]).reason)
    }
  } catch {
    // not JSON
  }
  if (status === 401 || oauth === 'invalid_grant') {
    return new PlatformError(`youtube returned HTTP ${status}: ${RECONNECT_REQUIRED}`, 'reconnect_required')
  }
  if (status === 429 || reason === 'quotaExceeded' || reason === 'rateLimitExceeded') {
    return new PlatformError(`youtube returned HTTP ${status}: ${RATE_LIMITED}`, 'rate_limited')
  }
  return new PlatformError(`youtube returned HTTP ${status}: ${oauth}${message}`)
}

export class YouTubeClient {
  readonly apiBase: string
  readonly tokenURL: string
  private readonly fetcher: Fetch
  private readonly signal?: AbortSignal

  constructor(options: YouTubeClientOptions = {}) {
    this.apiBase = (options.apiBase ?? YOUTUBE_API_BASE).replace(/\/+$/, '')
    this.tokenURL = options.tokenURL ?? YOUTUBE_TOKEN_URL
    this.fetcher = options.fetch ?? fetch
    this.signal = options.signal
  }

  withSignal(signal: AbortSignal): YouTubeClient {
    return new YouTubeClient({ apiBase: this.apiBase, tokenURL: this.tokenURL, fetch: this.fetcher, signal })
  }

  private async call(url: string, init: RequestInit): Promise<Record<string, unknown>> {
    const response = await platformFetch(this.fetcher, 'youtube', url, init, this.signal)
    const body = await readBody(response, 'youtube', this.signal)
    if (response.status < 200 || response.status > 299) throw youtubeError(response.status, body)
    return object(decodeJSON(body, 'youtube'))
  }

  private postToken(form: Record<string, string>): Promise<Record<string, unknown>> {
    return this.call(this.tokenURL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(form),
    })
  }

  private get(accessToken: string, path: string, query: Record<string, string>): Promise<Record<string, unknown>> {
    return this.call(`${this.apiBase}${path}?${new URLSearchParams(query)}`, { headers: { Authorization: `Bearer ${accessToken}` } })
  }

  async exchangeCode(
    code: string,
    clientID: string,
    clientSecret: string,
    redirectURI: string,
  ): Promise<{ accessToken: string; refreshToken: string }> {
    const out = await this.postToken({
      grant_type: 'authorization_code',
      code,
      client_id: clientID,
      client_secret: clientSecret,
      redirect_uri: redirectURI,
    })
    const accessToken = text(out.access_token)
    const refreshToken = text(out.refresh_token)
    if (accessToken === '' || refreshToken === '') throw new Error('google returned no access token or refresh token')
    return { accessToken, refreshToken }
  }

  async accessToken(clientID: string, clientSecret: string, refreshToken: string): Promise<string> {
    const out = await this.postToken({
      grant_type: 'refresh_token',
      refresh_token: refreshToken,
      client_id: clientID,
      client_secret: clientSecret,
    })
    const token = text(out.access_token)
    if (token === '') throw new Error('google returned no access token')
    return token
  }

  async channel(accessToken: string): Promise<YouTubeChannel> {
    const out = await this.get(accessToken, '/channels', { part: 'snippet,contentDetails', mine: 'true' })
    const items = list(out.items)
    if (items.length === 0) throw new PlatformError(NO_YOUTUBE_CHANNEL, 'no_channel')
    const item = object(items[0])
    return {
      id: text(item.id),
      title: text(object(item.snippet).title),
      uploadsPlaylistID: text(object(object(object(item.contentDetails).relatedPlaylists)).uploads),
    }
  }

  async allUploadIDs(accessToken: string, playlistID: string): Promise<string[]> {
    const ids: string[] = []
    let pageToken = ''
    for (;;) {
      const query: Record<string, string> = { part: 'contentDetails', playlistId: playlistID, maxResults: '50' }
      if (pageToken !== '') query.pageToken = pageToken
      const page = await this.get(accessToken, '/playlistItems', query)
      for (const item of list(page.items)) ids.push(text(object(object(item).contentDetails).videoId))
      pageToken = text(page.nextPageToken)
      if (pageToken === '') return ids
    }
  }

  async videos(accessToken: string, ids: string[]): Promise<YouTubeVideo[]> {
    const videos: YouTubeVideo[] = []
    for (let start = 0; start < ids.length; start += VIDEO_BATCH_SIZE) {
      const page = await this.get(accessToken, '/videos', {
        part: 'snippet,statistics,contentDetails,status',
        id: ids.slice(start, start + VIDEO_BATCH_SIZE).join(','),
      })
      for (const raw of list(page.items)) {
        const item = object(raw)
        const snippet = object(item.snippet)
        const statistics = object(item.statistics)
        const thumbnails = object(snippet.thumbnails)
        const size = THUMBNAIL_SIZES.find((name) => text(object(thumbnails[name]).url) !== '')
        videos.push({
          id: text(item.id),
          title: text(snippet.title),
          description: text(snippet.description),
          publishedAt: text(snippet.publishedAt),
          duration: text(object(item.contentDetails).duration),
          privacyStatus: text(object(item.status).privacyStatus),
          liveBroadcastContent: text(snippet.liveBroadcastContent),
          thumbnailURL: size ? text(object(thumbnails[size]).url) : '',
          viewCount: parseCount(statistics.viewCount),
          likeCount: parseCount(statistics.likeCount),
          commentCount: parseCount(statistics.commentCount),
        })
      }
    }
    return videos
  }
}
