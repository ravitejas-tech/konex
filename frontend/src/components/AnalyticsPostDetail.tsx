import { useState } from 'react'
import { ImageOff } from 'lucide-react'
import type { AnalyticsMetrics, AnalyticsPost } from '../api/analytics'
import { formatCount } from '../lib/formatCount'
import { formatDateTime } from '../utils/date'
import { PLATFORM_NAMES } from './AnalyticsPostList'

export const METRICS: { key: keyof AnalyticsMetrics; label: string }[] = [
  { key: 'views', label: 'Views' },
  { key: 'reach', label: 'Reach' },
  { key: 'likes', label: 'Likes' },
  { key: 'comments', label: 'Comments' },
  { key: 'saves', label: 'Saves' },
  { key: 'shares', label: 'Shares' },
]

const TYPE_LABELS: Record<AnalyticsPost['content_type'], string> = {
  image: 'Image',
  carousel: 'Carousel',
  video: 'Video',
  reel: 'Reel',
  short: 'Short',
}

interface Props {
  post: AnalyticsPost
  onBack?: () => void
}

export default function AnalyticsPostDetail({ post, onBack }: Props) {
  const [failedUrl, setFailedUrl] = useState('')
  const showThumb = post.thumbnail_url && failedUrl !== post.thumbnail_url
  const metrics = post.metrics ?? {}

  return (
    <div className="space-y-5 p-4">
      {onBack && (
        <button onClick={onBack} className="text-sm text-muted-foreground hover:text-foreground md:hidden">
          ← All posts
        </button>
      )}
      <div className="flex aspect-video w-full max-w-md items-center justify-center overflow-hidden rounded-lg bg-muted text-muted-foreground">
        {showThumb ? (
          <img
            src={post.thumbnail_url}
            alt=""
            className="h-full w-full object-cover"
            onError={() => setFailedUrl(post.thumbnail_url)}
          />
        ) : (
          <ImageOff size={28} />
        )}
      </div>
      <div>
        <h2 className="text-lg font-semibold">{post.title || 'Untitled post'}</h2>
        <p className="mt-0.5 text-xs text-muted-foreground">
          {TYPE_LABELS[post.content_type]} · {formatDateTime(post.posted_at)}
        </p>
      </div>
      {post.caption && <p className="whitespace-pre-line text-sm">{post.caption}</p>}
      <a
        href={post.permalink}
        target="_blank"
        rel="noreferrer"
        className="inline-block text-sm font-medium text-primary hover:underline"
      >
        Open on {PLATFORM_NAMES[post.platform]} ↗
      </a>
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {METRICS.filter((m) => metrics[m.key] !== undefined).map((m) => (
          <div key={m.key} className="surface p-3">
            <dt className="text-xs text-muted-foreground">{m.label}</dt>
            <dd className="text-xl font-semibold tabular-nums">{formatCount(metrics[m.key] as number)}</dd>
          </div>
        ))}
      </dl>
    </div>
  )
}
