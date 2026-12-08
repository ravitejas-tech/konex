import type { InstagramMedia } from './instagram.ts'
import type { YouTubeVideo } from './youtube.ts'

const MAX_POST_TITLE_CHARS = 120
// The Data API has no Shorts flag, so any upload of 3 minutes or less counts as a Short.
const MAX_SHORT_SECONDS = 180

export type Metrics = Record<string, number>

export interface AnalyticsPost {
  platform: 'instagram' | 'youtube'
  externalID: string
  contentType: string
  title: string
  caption: string
  permalink: string
  thumbnailURL: string
  postedAt: Date | null
  metrics: Metrics
}

function presentMetrics(counts: Record<string, number | null>): Metrics {
  const metrics: Metrics = {}
  for (const [key, value] of Object.entries(counts)) {
    if (value !== null) metrics[key] = value
  }
  return metrics
}

export function mapInstagramMedia(m: InstagramMedia): AnalyticsPost {
  let contentType = 'video'
  if (m.mediaProductType === 'REELS') contentType = 'reel'
  else if (m.mediaType === 'IMAGE') contentType = 'image'
  else if (m.mediaType === 'CAROUSEL_ALBUM') contentType = 'carousel'
  const firstLine = m.caption.split('\n', 1)[0]
  return {
    platform: 'instagram',
    externalID: m.id,
    contentType,
    title: Array.from(firstLine).slice(0, MAX_POST_TITLE_CHARS).join(''),
    caption: m.caption,
    permalink: m.permalink,
    thumbnailURL: m.thumbnailURL || m.mediaURL,
    postedAt: m.timestamp,
    metrics: presentMetrics({ likes: m.likeCount, comments: m.commentsCount }),
  }
}

const ISO_DURATION = /^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/

export function parseISODuration(value: string): number | null {
  const m = ISO_DURATION.exec(value)
  if (!m || value === 'PT') return null
  return [3600, 60, 1].reduce((sum, unit, i) => sum + (Number(m[i + 1] ?? 0) || 0) * unit, 0)
}

const RFC3339 = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/

export function parseRFC3339(value: string): Date | null {
  if (!RFC3339.test(value)) return null
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? null : date
}

export function mapYouTubeVideo(v: YouTubeVideo): AnalyticsPost | null {
  if (v.privacyStatus !== 'public' || v.liveBroadcastContent === 'upcoming' || v.liveBroadcastContent === 'live') return null
  const seconds = parseISODuration(v.duration)
  return {
    platform: 'youtube',
    externalID: v.id,
    contentType: seconds !== null && seconds <= MAX_SHORT_SECONDS ? 'short' : 'video',
    title: v.title,
    caption: v.description,
    permalink: 'https://www.youtube.com/watch?v=' + v.id,
    thumbnailURL: v.thumbnailURL,
    postedAt: parseRFC3339(v.publishedAt),
    metrics: presentMetrics({ views: v.viewCount, likes: v.likeCount, comments: v.commentCount }),
  }
}
