import { useMemo, useState } from 'react'
import { Instagram, Search, Youtube } from 'lucide-react'
import clsx from 'clsx'
import type { AnalyticsPlatform, AnalyticsPost } from '../api/analytics'
import { formatCount } from '../lib/formatCount'
import { formatDate } from '../utils/date'

type Tab = 'all' | AnalyticsPlatform
const TABS: { id: Tab; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'instagram', label: 'Instagram' },
  { id: 'youtube', label: 'YouTube' },
]

export const PLATFORM_NAMES: Record<AnalyticsPlatform, string> = { instagram: 'Instagram', youtube: 'YouTube' }

export const PlatformIcon = ({ platform, size = 16 }: { platform: AnalyticsPlatform; size?: number }) =>
  platform === 'instagram' ? <Instagram size={size} /> : <Youtube size={size} />

interface Props {
  posts: AnalyticsPost[]
  selectedId: string | undefined
  onSelect: (id: string) => void
}

export default function AnalyticsPostList({ posts, selectedId, onSelect }: Props) {
  const [query, setQuery] = useState('')
  const [tab, setTab] = useState<Tab>('all')

  const latestId = posts[0]?.id
  const visible = useMemo(() => {
    const q = query.trim().toLowerCase()
    return posts.filter(
      (p) =>
        (tab === 'all' || p.platform === tab) &&
        (!q || p.title.toLowerCase().includes(q) || p.caption.toLowerCase().includes(q)),
    )
  }, [posts, query, tab])

  return (
    <div className="flex h-full flex-col">
      <div className="space-y-3 border-b border-border p-3">
        <div className="relative">
          <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search titles…"
            className="w-full rounded-lg border border-border bg-background py-2 pl-8 pr-3 text-sm"
          />
        </div>
        <div className="flex gap-1">
          {TABS.map((t) => (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              className={clsx(
                'rounded-lg px-3 py-1 text-xs font-medium transition-colors',
                tab === t.id ? 'button-primary' : 'text-muted-foreground hover:bg-muted',
              )}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>
      <ul className="flex-1 overflow-y-auto">
        {visible.map((p) => (
          <li key={p.id}>
            <button
              onClick={() => onSelect(p.id)}
              className={clsx(
                'flex w-full items-center gap-3 border-b border-border px-3 py-3 text-left transition-colors hover:bg-muted',
                p.id === selectedId && 'bg-muted',
              )}
            >
              <span className="text-muted-foreground"><PlatformIcon platform={p.platform} /></span>
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-2">
                  <span className="truncate text-sm font-medium">{p.title || 'Untitled post'}</span>
                  {p.id === latestId && (
                    <span className="rounded bg-primary/10 px-1.5 py-0.5 text-[10px] font-semibold text-primary">Latest</span>
                  )}
                </span>
                <span className="text-xs text-muted-foreground">{formatDate(p.posted_at)}</span>
              </span>
              {p.metrics?.views !== undefined && (
                <span className="text-xs font-medium tabular-nums">{formatCount(p.metrics.views)}</span>
              )}
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}
