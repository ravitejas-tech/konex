import type { AnalyticsMetrics, AnalyticsPost } from '../api/analytics'
import { formatCount } from '../lib/formatCount'
import { parseUtcDate } from '../utils/date'
import { METRICS } from './AnalyticsPostDetail'

/** Totals for posts published in the current calendar month (local time). Metrics are each post's lifetime counts. */
export default function AnalyticsMonthSummary({ posts }: { posts: AnalyticsPost[] }) {
  const now = new Date()
  const monthPosts = posts.filter((p) => {
    const d = parseUtcDate(p.posted_at)
    return d && d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth()
  })
  const totals: AnalyticsMetrics = {}
  for (const p of monthPosts) {
    for (const { key } of METRICS) {
      const v = p.metrics?.[key]
      if (v !== undefined) totals[key] = (totals[key] ?? 0) + v
    }
  }
  const tiles = [
    { label: 'Posts', value: monthPosts.length },
    ...METRICS.filter((m) => totals[m.key] !== undefined).map((m) => ({ label: m.label, value: totals[m.key] as number })),
  ]

  return (
    <section className="mb-4" aria-label="This month">
      <h2 className="mb-2 text-sm font-medium text-muted-foreground">
        Posted in {now.toLocaleString(undefined, { month: 'long', year: 'numeric' })} · lifetime totals
      </h2>
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
        {tiles.map((t) => (
          <div key={t.label} className="surface p-3">
            <dt className="text-xs text-muted-foreground">{t.label}</dt>
            <dd className="text-2xl font-semibold tabular-nums">{formatCount(t.value)}</dd>
          </div>
        ))}
      </dl>
    </section>
  )
}
