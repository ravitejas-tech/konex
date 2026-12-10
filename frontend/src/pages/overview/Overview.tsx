import { useCallback } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { keepPreviousData, useQuery, type UseQueryResult } from '@tanstack/react-query'
import { AlertCircle, ChevronRight, Inbox, Mail, RefreshCw, Send, UserPlus, XCircle, type LucideIcon } from 'lucide-react'
import clsx from 'clsx'
import { getOverviewStats } from '../../api/overview'
import { campaignProgress, listCampaigns, listSendingCampaigns } from '../../api/campaigns'
import type { RecordPage } from '../../api/records'
import {
  Avatar, Button, ButtonLink, Card, EmptyState, IconBlob, ProgressBar, SectionTitle, Segmented, Skeleton, StatTile, StatusPill,
} from '../../components/ui'
import { apiMessage } from '../../lib/apiMessage'
import { formatCount } from '../../lib/formatCount'
import { parseDate, plural, shortDate } from '../../lib/format'
import { CAMPAIGN_STATUS, type Tone } from '../../lib/tones'
import { useAuthStore } from '../../store/auth'
import type { AttentionItem, Campaign, OverviewPeriod, OverviewStats } from '../../types'

const PERIODS: { value: OverviewPeriod; label: string }[] = [
  { value: 'week', label: 'This week' },
  { value: 'month', label: 'This month' },
  { value: 'all', label: 'All time' },
]

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const REFRESH_MS = 30_000

function usePeriodParam(): [OverviewPeriod, (period: OverviewPeriod) => void] {
  const [params, setParams] = useSearchParams()
  const raw = params.get('period')
  const period: OverviewPeriod = raw === 'week' || raw === 'all' ? raw : 'month'
  const setPeriod = useCallback(
    (next: OverviewPeriod) => {
      setParams(
        (current) => {
          const updated = new URLSearchParams(current)
          if (next === 'month') updated.delete('period')
          else updated.set('period', next)
          return updated
        },
        { replace: true },
      )
    },
    [setParams],
  )
  return [period, setPeriod]
}

function bigNumber(n: number): string {
  return n >= 10_000 ? formatCount(n) : n.toLocaleString()
}

function greeting(now: Date): string {
  const hour = now.getHours()
  if (hour < 12) return 'Good morning'
  if (hour < 18) return 'Good afternoon'
  return 'Good evening'
}

function bucketDate(value: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value)
  if (match) return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
  return parseDate(value)
}

function previousLabel(period: OverviewPeriod): string {
  return period === 'week' ? 'last week' : 'last month'
}

function sentHint(stats: OverviewStats, period: OverviewPeriod): string {
  const previous = stats.emails_sent_previous
  if (previous === null || period === 'all') {
    return period === 'week' ? 'this week' : period === 'month' ? 'this month' : 'all time'
  }
  const unit = previousLabel(period)
  if (previous === 0) return stats.emails_sent === 0 ? `Same as ${unit}` : `Up from 0 ${unit}`
  const change = Math.round(((stats.emails_sent - previous) / previous) * 100)
  if (change === 0) return `Same as ${unit}`
  return `${change > 0 ? '+' : '−'}${Math.abs(change).toLocaleString()}% on ${unit}`
}

function chartTitle(period: OverviewPeriod): string {
  if (period === 'week') return 'Emails sent per day'
  if (period === 'month') return 'Emails sent per week'
  return 'Emails sent per month'
}

function chartCaption(period: OverviewPeriod, series: OverviewStats['series']): string {
  const first = series.length ? bucketDate(series[0].start) : null
  if (period === 'month') return (first ?? new Date()).toLocaleDateString(undefined, { month: 'long' })
  if (period === 'week') return 'This week'
  return first ? `Since ${MONTHS[first.getMonth()]} ${first.getFullYear()}` : 'All time'
}

function barLabel(period: OverviewPeriod, start: string, index: number): { short: string; full: string } {
  if (period === 'month') return { short: `W${index + 1}`, full: `Week ${index + 1}` }
  const date = bucketDate(start)
  if (!date) return { short: '', full: '' }
  if (period === 'week') return { short: WEEKDAYS[date.getDay()], full: WEEKDAYS[date.getDay()] }
  return { short: MONTHS[date.getMonth()], full: `${MONTHS[date.getMonth()]} ${date.getFullYear()}` }
}

export default function Overview() {
  const user = useAuthStore((state) => state.user)
  const [period, setPeriod] = usePeriodParam()

  const sendingQuery = useQuery({
    queryKey: ['campaigns', 'sending'],
    queryFn: listSendingCampaigns,
    refetchInterval: (query) => (query.state.data?.some((campaign) => campaign.status === 'sending') ? REFRESH_MS : false),
  })
  const anySending = sendingQuery.data?.some((campaign) => campaign.status === 'sending') ?? false

  const statsQuery = useQuery({
    queryKey: ['overview', 'stats', period],
    queryFn: () => getOverviewStats(period),
    placeholderData: keepPreviousData,
    refetchInterval: (query) => (anySending || (query.state.data?.campaigns_sending ?? 0) > 0 ? REFRESH_MS : false),
  })

  const recentQuery = useQuery({
    queryKey: ['campaigns', 'recent'],
    queryFn: () => listCampaigns({ page: 1, perPage: 5 }),
    refetchInterval: anySending ? REFRESH_MS : false,
  })

  const stats = statsQuery.data
  const statsPeriod = stats?.period ?? period
  const firstRun = stats !== undefined && stats.contacts_total === 0 && stats.campaigns_total === 0
  const now = new Date()
  const firstName = (user?.name || user?.email?.split('@')[0] || '').trim().split(/\s+/)[0]

  const header = (
    <header className="flex items-center gap-3">
      <Avatar name={user?.name || user?.email || '?'} size={48} />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <h1 className="truncate font-display text-[22px] font-semibold leading-tight md:text-[28px]">
          {greeting(now)}{firstName ? `, ${firstName}` : ''}
        </h1>
        <p className="truncate text-[13px] text-muted-foreground md:text-sm">
          {now.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}
        </p>
      </div>
    </header>
  )

  if (statsQuery.isError && !stats) {
    return (
      <>
        {header}
        <EmptyState
          icon={AlertCircle}
          tone="rose"
          title="Couldn't load the numbers"
          body={apiMessage(statsQuery.error, 'Check your connection and try again.')}
          action={<Button icon={RefreshCw} onClick={() => statsQuery.refetch()}>Retry</Button>}
        />
      </>
    )
  }

  if (firstRun) {
    const shares = stats.attention?.filter((item) => item.kind === 'incoming_share') ?? []
    return (
      <>
        {header}
        {shares.map((item) => <AttentionRow key={attentionKey(item)} item={item} />)}
        <FirstRun />
      </>
    )
  }

  const sending = sendingQuery.data ?? []
  const attention = stats?.attention ?? []
  const hasSide = sending.length > 0 || attention.length > 0 || sendingQuery.isError

  return (
    <>
      {header}

      {stats ? (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
          <StatTile tone="pistachio" value={bigNumber(stats.emails_sent)} label="Emails sent" hint={sentHint(stats, statsPeriod)} />
          <StatTile
            tone="mint"
            value={stats.delivery_rate === null ? '—' : `${stats.delivery_rate.toFixed(1)}%`}
            label="Delivered"
            hint={
              stats.delivery_rate === null
                ? 'Nothing sent yet'
                : stats.emails_failed === 0
                  ? 'None failed'
                  : `${bigNumber(stats.emails_failed)} failed`
            }
          />
          <StatTile
            tone="peach"
            value={bigNumber(stats.contacts_total)}
            label="Contacts"
            hint={stats.contacts_new_week > 0 ? `+${bigNumber(stats.contacts_new_week)} this week` : 'None new this week'}
          />
          <StatTile
            tone="sky"
            value={bigNumber(stats.campaigns_total)}
            label="Campaigns"
            hint={stats.campaigns_sending > 0 ? `${stats.campaigns_sending.toLocaleString()} sending now` : 'None sending now'}
          />
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
          {[0, 1, 2, 3].map((i) => <Skeleton key={i} rows={1} height={112} />)}
        </div>
      )}

      <Segmented options={PERIODS} value={period} onChange={setPeriod} label="Period" className="md:max-w-md" />

      <div className={clsx('grid grid-cols-1 gap-4 md:gap-6', hasSide && 'lg:grid-cols-5')}>
        <div className={clsx(hasSide && 'lg:col-span-3')}>
          {stats ? (
            <SentChart period={statsPeriod} series={stats.series ?? []} stale={statsQuery.isPlaceholderData} />
          ) : (
            <Skeleton rows={1} height={210} />
          )}
        </div>

        {(hasSide || sendingQuery.isLoading) && (
          <div className="flex flex-col gap-4 lg:col-span-2">
            {sendingQuery.isLoading ? (
              <Skeleton rows={1} height={118} />
            ) : sendingQuery.isError ? (
              <Card variant="row" className="flex items-center gap-3">
                <span className="flex-1 text-sm font-bold text-muted-foreground">
                  {apiMessage(sendingQuery.error, "Couldn't load campaigns that are sending.")}
                </span>
                <Button size="sm" variant="secondary" icon={RefreshCw} onClick={() => sendingQuery.refetch()}>Retry</Button>
              </Card>
            ) : (
              sending.map((campaign) => <SendingCard key={campaign.id} campaign={campaign} />)
            )}
            {attention.map((item) => <AttentionRow key={attentionKey(item)} item={item} />)}
          </div>
        )}
      </div>

      <RecentCampaigns query={recentQuery} />
    </>
  )
}

function SentChart({ period, series, stale }: { period: OverviewPeriod; series: OverviewStats['series']; stale: boolean }) {
  const max = series.reduce((top, point) => Math.max(top, point.sent), 0)
  const maxIndex = max > 0 ? series.findIndex((point) => point.sent === max) : -1
  const inline = series.length <= 5
  const bars = series.map((point, index) => ({ ...point, ...barLabel(period, point.start, index) }))
  const title = chartTitle(period)
  const description = bars.length
    ? `${title}: ${bars.map((bar) => `${bar.full} ${bar.sent.toLocaleString()}`).join(', ')}`
    : `${title}: no data yet`
  const denseLabels = bars.length > 12

  return (
    <section
      aria-busy={stale || undefined}
      className={clsx('flex h-full flex-col gap-3.5 rounded-card bg-card p-[18px] shadow-clay transition-opacity md:p-6', stale && 'opacity-60')}
    >
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="font-display text-[19px] font-medium">{title}</h2>
        <span className="shrink-0 text-xs font-bold text-muted-foreground">{chartCaption(period, series)}</span>
      </div>
      {bars.length === 0 ? (
        <p className="py-8 text-center text-sm text-muted-foreground">Nothing sent yet.</p>
      ) : (
        <>
          <div role="img" aria-label={description} className="flex h-[150px] gap-2.5 px-1.5 md:h-[200px] md:gap-4">
            {bars.map((bar, index) => {
              const highlighted = index === maxIndex
              const pct = max > 0 ? (bar.sent / max) * (inline ? 100 : 84) : 0
              return (
                <div key={`${bar.start}-${index}`} className="flex min-w-0 flex-1 flex-col items-center gap-1.5">
                  <div className="relative w-full flex-1">
                    {highlighted && !inline && (
                      <span
                        className="absolute inset-x-0 text-center text-[11px] font-extrabold"
                        style={{ bottom: `calc(${pct}% + 4px)` }}
                      >
                        {bigNumber(bar.sent)}
                      </span>
                    )}
                    <span
                      className={clsx(
                        'absolute inset-x-0 bottom-0 mx-auto max-w-14 rounded-[12px_12px_8px_8px]',
                        highlighted ? 'bg-primary shadow-btn' : bar.sent > 0 ? 'bg-tone-mint shadow-blob' : 'bg-muted shadow-well',
                      )}
                      style={{ height: `max(${pct}%, 6px)` }}
                    />
                  </div>
                  <span
                    className={clsx(
                      'max-w-full truncate text-[11px]',
                      highlighted ? 'font-extrabold text-foreground' : 'font-bold text-muted-foreground',
                      denseLabels && !highlighted && index % 2 === 1 && 'invisible',
                    )}
                  >
                    {highlighted && inline ? `${bar.short} · ${bigNumber(bar.sent)}` : bar.short}
                  </span>
                </div>
              )
            })}
          </div>
          {max === 0 && <p className="text-center text-[13px] text-muted-foreground">No emails sent in this period yet.</p>}
        </>
      )}
    </section>
  )
}

function SendingCard({ campaign }: { campaign: Campaign }) {
  const paused = campaign.status === 'paused'
  const done = campaign.total_sent + campaign.total_failed
  return (
    <Link
      to={`/campaigns/${campaign.id}`}
      className={clsx(
        'flex flex-col gap-2.5 rounded-[26px] p-4 text-foreground shadow-tile transition hover:brightness-[1.02] focus-ring',
        paused ? 'bg-tone-butter' : 'bg-tone-sky',
      )}
    >
      <div className="flex items-center gap-2.5">
        <span className={clsx('text-xs font-extrabold uppercase tracking-[.06em]', paused ? 'text-tone-butter-ink' : 'text-tone-sky-ink')}>
          {paused ? 'Paused' : 'Sending now'}
        </span>
        <span className="flex-1" />
        <span className="text-[13px] font-extrabold">
          {done.toLocaleString()} / {campaign.total_recipients.toLocaleString()}
        </span>
      </div>
      <span className="truncate text-base font-extrabold">{campaign.name}</span>
      <ProgressBar value={campaignProgress(campaign)} label={`${campaign.name}: ${done} of ${campaign.total_recipients} done`} />
    </Link>
  )
}

function attentionKey(item: AttentionItem): string {
  if (item.kind === 'reconnect') return `r-${item.sender_id}`
  if (item.kind === 'incoming_share') return `s-${item.id}`
  return `f-${item.id}`
}

function AttentionRow({ item }: { item: AttentionItem }) {
  if (item.kind === 'incoming_share') {
    return (
      <Link
        to={`/contacts/shared/${item.id}`}
        className="flex items-center gap-3 rounded-[24px] bg-tone-peach px-4 py-3.5 text-foreground shadow-tile transition hover:brightness-[1.02] focus-ring"
      >
        <span className="flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-[14px] bg-accent text-accent-foreground shadow-blob">
          <Inbox size={20} strokeWidth={2.2} aria-hidden="true" />
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="text-[15px] font-extrabold leading-snug">
            {item.from || 'Someone'} sent you {plural(item.count, 'contact')}
          </span>
          <span className="text-[13px] text-tone-peach-ink">Review them before they're added</span>
        </span>
        <ChevronRight size={18} strokeWidth={2.4} aria-hidden="true" className="shrink-0 text-tone-peach-ink" />
      </Link>
    )
  }
  const reconnect = item.kind === 'reconnect'
  return (
    <Link
      to={reconnect ? '/settings/accounts' : `/campaigns/${item.id}`}
      className="flex items-center gap-3 rounded-[24px] bg-card px-4 py-3.5 text-foreground shadow-clay-sm transition hover:bg-secondary focus-ring"
    >
      <span
        className={clsx(
          'flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-[14px] text-foreground shadow-blob',
          reconnect ? 'bg-accent' : 'bg-tone-rose-strong',
        )}
      >
        {reconnect ? <AlertCircle size={20} strokeWidth={2.2} aria-hidden="true" /> : <XCircle size={20} strokeWidth={2.2} aria-hidden="true" />}
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="truncate text-[15px] font-extrabold">{reconnect ? `Reconnect ${item.email}` : `${item.name} failed`}</span>
        <span className="text-[13px] text-muted-foreground">
          {reconnect ? "Campaigns can't send from it until then" : 'Open it to see what went wrong'}
        </span>
      </span>
      <ChevronRight size={18} strokeWidth={2.4} aria-hidden="true" className="shrink-0 text-muted-foreground" />
    </Link>
  )
}

function campaignLine(campaign: Campaign): string {
  const date = shortDate(campaign.sent_at || campaign.created)
  if (campaign.status === 'draft') return [date, plural(campaign.total_recipients, 'contact')].filter(Boolean).join(' · ')
  const parts = [date, `${campaign.total_sent.toLocaleString()} sent`]
  if (campaign.total_failed > 0) parts.push(`${campaign.total_failed.toLocaleString()} failed`)
  return parts.filter(Boolean).join(' · ')
}

function RecentCampaigns({ query }: { query: UseQueryResult<RecordPage<Campaign>> }) {
  const items = query.data?.items ?? []
  return (
    <section className="flex flex-col gap-2.5">
      <SectionTitle
        action={
          <Link to="/campaigns" className="rounded-[10px] px-1 text-sm font-extrabold text-primary hover:underline focus-ring">
            See all
          </Link>
        }
      >
        Recent campaigns
      </SectionTitle>
      {query.isLoading ? (
        <Skeleton rows={3} height={64} />
      ) : query.isError ? (
        <Card variant="row" className="flex items-center gap-3">
          <span className="flex-1 text-sm font-bold text-muted-foreground">{apiMessage(query.error, "Couldn't load campaigns.")}</span>
          <Button size="sm" variant="secondary" icon={RefreshCw} onClick={() => query.refetch()}>Retry</Button>
        </Card>
      ) : items.length === 0 ? (
        <EmptyState
          icon={Send}
          tone="sky"
          title="No campaigns yet"
          body="Write a message, pick contacts and send it from your Gmail."
          action={<ButtonLink to="/campaigns/new">New campaign</ButtonLink>}
        />
      ) : (
        <div className="flex flex-col rounded-[26px] bg-secondary px-4 py-0.5 shadow-clay md:px-5">
          {items.map((campaign, index) => {
            const status = CAMPAIGN_STATUS[campaign.status] ?? { label: campaign.status, tone: 'muted' as Tone }
            return (
              <Link
                key={campaign.id}
                to={`/campaigns/${campaign.id}`}
                className={clsx('flex items-center gap-3 py-3.5 text-foreground focus-ring', index > 0 && 'border-t-2 border-muted')}
              >
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="truncate text-[15px] font-extrabold">{campaign.name}</span>
                  <span className="truncate text-[13px] text-muted-foreground">{campaignLine(campaign)}</span>
                </span>
                <StatusPill tone={status.tone}>{status.label}</StatusPill>
              </Link>
            )
          })}
        </div>
      )}
    </section>
  )
}

const FIRST_STEPS: { to: string; icon: LucideIcon; tone: Tone; title: string; body: string }[] = [
  { to: '/contacts', icon: UserPlus, tone: 'peach', title: 'Add contacts', body: 'Add people one by one or import a CSV' },
  { to: '/settings/accounts', icon: Mail, tone: 'mint', title: 'Connect Gmail', body: 'Campaigns go out from your own Gmail' },
  { to: '/campaigns/new', icon: Send, tone: 'sky', title: 'New campaign', body: 'Write a message and send it in batches' },
]

function FirstRun() {
  return (
    <Card className="flex w-full flex-col gap-4 lg:p-8">
      <div className="flex flex-col gap-1">
        <h2 className="font-display text-xl font-semibold">Welcome to Konex</h2>
        <p className="text-sm leading-relaxed text-muted-foreground">Three steps to your first campaign.</p>
      </div>
      <ol className="flex flex-col lg:grid lg:grid-cols-3 lg:gap-4">
        {FIRST_STEPS.map((step, index) => (
          <li key={step.to} className={clsx(index > 0 && 'border-t-2 border-muted lg:border-t-0')}>
            <Link to={step.to} className="flex items-center gap-3.5 py-3.5 text-foreground focus-ring lg:h-full lg:rounded-tile lg:bg-secondary lg:p-5 lg:shadow-clay-sm lg:transition lg:hover:bg-card">
              <IconBlob icon={step.icon} tone={step.tone} />
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="text-[15px] font-extrabold">{index + 1}. {step.title}</span>
                <span className="text-[13px] text-muted-foreground">{step.body}</span>
              </span>
              <ChevronRight size={18} strokeWidth={2.4} aria-hidden="true" className="shrink-0 text-muted-foreground" />
            </Link>
          </li>
        ))}
      </ol>
    </Card>
  )
}
