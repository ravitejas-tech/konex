import {
  decodeJSON,
  type Fetch,
  list,
  object,
  PlatformError,
  platformFetch,
  RATE_LIMITED,
  readBody,
  RECONNECT_REQUIRED,
  text,
} from './platform.ts'

export const INSTAGRAM_GRAPH_BASE = 'https://graph.instagram.com'
export const INSTAGRAM_LOGIN_BASE = 'https://api.instagram.com'
const GRAPH_VERSION = 'v26.0'
const MEDIA_FIELDS = 'id,caption,media_type,media_product_type,permalink,thumbnail_url,media_url,timestamp,like_count,comments_count'
const INSIGHT_METRICS = 'reach,saved,shares,views'

export interface InstagramAccount {
  userID: string
  username: string
}

export interface InstagramMedia {
  id: string
  caption: string
  mediaType: string
  mediaProductType: string
  permalink: string
  thumbnailURL: string
  mediaURL: string
  timestamp: Date | null
  likeCount: number | null
  commentsCount: number | null
}

export interface TokenGrant {
  token: string
  expiresInMs: number
}

export interface InstagramClientOptions {
  graphBase?: string
  loginBase?: string
  fetch?: Fetch
  signal?: AbortSignal
}

const INSTAGRAM_TIME = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(\.\d+)?([+-])(\d{2})(\d{2})$/

export function parseInstagramTime(value: string): Date | null {
  if (value === '') return null
  const m = INSTAGRAM_TIME.exec(value)
  if (!m) throw new Error(`parse instagram timestamp "${value}": invalid format`)
  const [year, month, day, hour, minute, second] = m.slice(1, 7).map(Number)
  const millis = m[7] ? Math.floor(Number('0' + m[7]) * 1000) : 0
  const utc = Date.UTC(year, month - 1, day, hour, minute, second, millis)
  const check = new Date(Date.UTC(year, month - 1, day, hour, minute, second))
  if (check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day || hour > 23 || minute > 59 || second > 59) {
    throw new Error(`parse instagram timestamp "${value}": out of range`)
  }
  const offset = (m[8] === '-' ? -1 : 1) * (Number(m[9]) * 60 + Number(m[10])) * 60_000
  return new Date(utc - offset)
}

const count = (value: unknown): number | null => (typeof value === 'number' && Number.isInteger(value) ? value : null)

export function instagramError(status: number, body: string): PlatformError {
  let code = 0
  let message = ''
  try {
    const meta = object(object(JSON.parse(body)).error)
    code = typeof meta.code === 'number' ? meta.code : 0
    message = text(meta.message)
  } catch {
    // not JSON
  }
  if ([4, 17, 32, 613].includes(code)) {
    return new PlatformError(`instagram returned HTTP ${status}: ${message}: ${RATE_LIMITED}`, 'rate_limited')
  }
  if (code === 190) return new PlatformError(`instagram returned HTTP ${status}: ${message}: ${RECONNECT_REQUIRED}`, 'reconnect_required')
  if (status === 429) return new PlatformError(`instagram returned HTTP ${status}: ${RATE_LIMITED}`, 'rate_limited')
  return new PlatformError(`instagram returned HTTP ${status}: ${message}`)
}

export class InstagramClient {
  readonly graphBase: string
  readonly loginBase: string
  private readonly fetcher: Fetch
  private readonly signal?: AbortSignal

  constructor(options: InstagramClientOptions = {}) {
    this.graphBase = (options.graphBase ?? INSTAGRAM_GRAPH_BASE).replace(/\/+$/, '')
    this.loginBase = (options.loginBase ?? INSTAGRAM_LOGIN_BASE).replace(/\/+$/, '')
    this.fetcher = options.fetch ?? fetch
    this.signal = options.signal
  }

  withSignal(signal: AbortSignal): InstagramClient {
    return new InstagramClient({ graphBase: this.graphBase, loginBase: this.loginBase, fetch: this.fetcher, signal })
  }

  private async call(url: string, init: RequestInit = {}): Promise<Record<string, unknown>> {
    const response = await platformFetch(this.fetcher, 'instagram', url, init, this.signal)
    const body = await readBody(response, 'instagram', this.signal)
    if (response.status < 200 || response.status > 299) throw instagramError(response.status, body)
    return object(decodeJSON(body, 'instagram'))
  }

  private graphURL(path: string, query: Record<string, string>): string {
    return `${this.graphBase}/${GRAPH_VERSION}${path}?${new URLSearchParams(query)}`
  }

  async exchangeCode(code: string, appID: string, appSecret: string, redirectURI: string): Promise<string> {
    const out = await this.call(`${this.loginBase}/oauth/access_token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: appID,
        client_secret: appSecret,
        grant_type: 'authorization_code',
        redirect_uri: redirectURI,
        code,
      }),
    })
    const token = text(out.access_token) || text(object(list(out.data)[0]).access_token)
    if (token === '') throw new Error('instagram returned no access token.')
    return token
  }

  longLivedToken(shortToken: string, appSecret: string): Promise<TokenGrant> {
    return this.tokenGrant('/access_token', { grant_type: 'ig_exchange_token', client_secret: appSecret, access_token: shortToken })
  }

  refreshToken(token: string): Promise<TokenGrant> {
    return this.tokenGrant('/refresh_access_token', { grant_type: 'ig_refresh_token', access_token: token })
  }

  private async tokenGrant(path: string, query: Record<string, string>): Promise<TokenGrant> {
    const out = await this.call(`${this.graphBase}${path}?${new URLSearchParams(query)}`)
    const token = text(out.access_token)
    if (token === '') throw new Error('instagram returned no access token.')
    return { token, expiresInMs: (typeof out.expires_in === 'number' ? out.expires_in : 0) * 1000 }
  }

  async account(token: string): Promise<InstagramAccount> {
    const out = await this.call(this.graphURL('/me', { fields: 'user_id,username', access_token: token }))
    let account = out
    if (text(account.user_id) === '') account = object(list(out.data)[0])
    if (text(account.user_id) === '') throw new Error('instagram returned no account.')
    return { userID: text(account.user_id), username: text(account.username) }
  }

  async allMedia(userID: string, token: string): Promise<InstagramMedia[]> {
    let next = this.graphURL(`/${encodeURIComponent(userID)}/media`, { fields: MEDIA_FIELDS, limit: '50', access_token: token })
    const all: InstagramMedia[] = []
    while (next !== '') {
      const page = await this.call(next)
      for (const raw of list(page.data)) {
        const m = object(raw)
        all.push({
          id: text(m.id),
          caption: text(m.caption),
          mediaType: text(m.media_type),
          mediaProductType: text(m.media_product_type),
          permalink: text(m.permalink),
          thumbnailURL: text(m.thumbnail_url),
          mediaURL: text(m.media_url),
          timestamp: parseInstagramTime(text(m.timestamp)),
          likeCount: count(m.like_count),
          commentsCount: count(m.comments_count),
        })
      }
      next = text(object(page.paging).next)
    }
    return all
  }

  async insights(mediaID: string, token: string): Promise<Record<string, number>> {
    const out = await this.call(this.graphURL(`/${encodeURIComponent(mediaID)}/insights`, { metric: INSIGHT_METRICS, access_token: token }))
    const metrics: Record<string, number> = {}
    for (const raw of list(out.data)) {
      const metric = object(raw)
      const values = list(metric.values)
      if (values.length === 0) continue
      const value = object(values[0]).value ?? 0
      if (typeof value !== 'number' || !Number.isInteger(value)) {
        throw new Error(`decode instagram response: metric ${text(metric.name)} has no whole-number value`)
      }
      const name = text(metric.name)
      metrics[name === 'saved' ? 'saves' : name] = value
    }
    return metrics
  }
}
