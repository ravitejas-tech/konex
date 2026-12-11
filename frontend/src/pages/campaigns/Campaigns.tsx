import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { Plus, Search, SearchX, Send, X } from 'lucide-react'
import {
  Button, ButtonLink, Card, EmptyState, FilterChips, IconButton, PageHeader, Pagination, ProgressBar, SearchField,
  Skeleton, StatusPill,
} from '../../components/ui'
import { campaignCounts, campaignProgress, listCampaigns, type CampaignFilter } from '../../api/campaigns'
import { PAGE_SIZE, usePageParam } from '../../lib/paging'
import { plural, shortDate } from '../../lib/format'
import { useDebounced } from '../../lib/useDebounced'
import { CAMPAIGN_STATUS } from '../../lib/tones'
import type { Campaign } from '../../types'
import { ErrorState, StatusIcon } from './campaignUi'

type CampaignRow = Campaign & { status_changed_at?: string | null }

const FILTERS: Array<{ value: CampaignFilter; label: string }> = [
  { value: 'all', label: 'All' },
  { value: 'sending', label: 'Sending' },
  { value: 'paused', label: 'Paused' },
  { value: 'draft', label: 'Drafts' },
  { value: 'completed', label: 'Sent' },
  { value: 'failed', label: 'Failed' },
]

function isFilter(value: string | null): value is CampaignFilter {
  return FILTERS.some((filter) => filter.value === value)
}

function campaignLink(campaign: Campaign): string {
  return campaign.status === 'draft' ? `/campaigns/new?draft=${campaign.id}` : `/campaigns/${campaign.id}`
}

function summary(campaign: CampaignRow): string {
  const done = campaign.total_sent + campaign.total_failed
  switch (campaign.status) {
    case 'sending':
      return `Sending · ${done.toLocaleString()} of ${campaign.total_recipients.toLocaleString()}`
    case 'paused':
      return `Paused · ${done.toLocaleString()} of ${campaign.total_recipients.toLocaleString()}`
    case 'draft':
      return campaign.total_recipients
        ? `Draft · ${plural(campaign.total_recipients, 'contact')} picked`
        : 'Draft · no contacts picked yet'
    case 'completed': {
      const date = shortDate(campaign.sent_at || campaign.status_changed_at || campaign.created)
      const failed = campaign.total_failed ? ` · ${campaign.total_failed.toLocaleString()} failed` : ''
      return `${date} · ${campaign.total_sent.toLocaleString()} sent${failed}`
    }
    case 'failed':
      return `${shortDate(campaign.status_changed_at || campaign.created)} · ${campaign.error_message || 'Sending stopped'}`
  }
}

function hasProgress(campaign: Campaign): boolean {
  return campaign.status === 'sending' || campaign.status === 'paused'
}

function CampaignCard({ campaign }: { campaign: CampaignRow }) {
  const progress = campaignProgress(campaign)
  return (
    <Link
      to={campaignLink(campaign)}
      className="flex flex-col gap-2.5 rounded-[22px] bg-card px-3.5 py-[13px] shadow-clay-sm transition hover:bg-secondary focus-ring"
    >
      <span className="flex items-center gap-3">
        <StatusIcon status={campaign.status} />
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="truncate text-[15px] font-extrabold">{campaign.name}</span>
          <span className="truncate text-[13px] text-muted-foreground">{summary(campaign)}</span>
        </span>
        {hasProgress(campaign) && <span className="text-[13px] font-extrabold">{progress}%</span>}
      </span>
      {hasProgress(campaign) && <ProgressBar value={progress} label={`${campaign.name} progress`} className="h-2.5" />}
    </Link>
  )
}

function CampaignTable({ campaigns }: { campaigns: CampaignRow[] }) {
  const navigate = useNavigate()
  return (
    <Card padded={false} className="hidden overflow-hidden lg:block">
      <table className="w-full text-left text-sm">
        <thead>
          <tr className="text-xs font-extrabold uppercase tracking-wide text-muted-foreground">
            <th scope="col" className="px-5 py-3.5">Campaign</th>
            <th scope="col" className="px-3 py-3.5">Status</th>
            <th scope="col" className="w-56 px-3 py-3.5">Progress</th>
            <th scope="col" className="px-5 py-3.5 text-right">Date</th>
          </tr>
        </thead>
        <tbody>
          {campaigns.map((campaign) => {
            const status = CAMPAIGN_STATUS[campaign.status]
            const progress = campaignProgress(campaign)
            const date = campaign.status === 'completed' ? campaign.sent_at || campaign.created : campaign.created
            return (
              <tr
                key={campaign.id}
                onClick={() => navigate(campaignLink(campaign))}
                className="cursor-pointer border-t-2 border-muted transition hover:bg-secondary"
              >
                <td className="max-w-0 px-5 py-3">
                  <div className="flex items-center gap-3">
                    <StatusIcon status={campaign.status} />
                    <div className="flex min-w-0 flex-col gap-0.5">
                      <Link
                        to={campaignLink(campaign)}
                        onClick={(event) => event.stopPropagation()}
                        className="truncate font-extrabold text-foreground hover:text-primary focus-ring rounded-md"
                      >
                        {campaign.name}
                      </Link>
                      <span className="truncate text-[13px] text-muted-foreground">
                        {campaign.status === 'failed' && campaign.error_message ? campaign.error_message : campaign.subject}
                      </span>
                    </div>
                  </div>
                </td>
                <td className="px-3 py-3">
                  <StatusPill tone={status.tone}>{status.label}</StatusPill>
                </td>
                <td className="px-3 py-3">
                  {hasProgress(campaign) ? (
                    <div className="flex items-center gap-3">
                      <ProgressBar value={progress} label={`${campaign.name} progress`} className="h-2.5 flex-1" />
                      <span className="w-10 text-right text-[13px] font-extrabold">{progress}%</span>
                    </div>
                  ) : campaign.status === 'draft' ? (
                    <span className="text-[13px] text-muted-foreground">
                      {campaign.total_recipients ? `${plural(campaign.total_recipients, 'contact')} picked` : 'No contacts yet'}
                    </span>
                  ) : (
                    <span className="text-[13px] text-muted-foreground">
                      {campaign.total_sent.toLocaleString()} sent
                      {campaign.total_failed > 0 && (
                        <span className="font-bold text-destructive"> · {campaign.total_failed.toLocaleString()} failed</span>
                      )}
                    </span>
                  )}
                </td>
                <td className="whitespace-nowrap px-5 py-3 text-right text-[13px] font-bold text-muted-foreground">{shortDate(date)}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </Card>
  )
}

export default function Campaigns() {
  const [params, setParams] = useSearchParams()
  const [page, setPage] = usePageParam()
  const rawStatus = params.get('status')
  const status: CampaignFilter = isFilter(rawStatus) ? rawStatus : 'all'
  const q = params.get('q') ?? ''

  const [searchOpen, setSearchOpen] = useState(q !== '')
  const [searchText, setSearchText] = useState(q)
  const debounced = useDebounced(searchText.trim(), 300)
  const lastSearch = useRef(q)

  useEffect(() => {
    if (q === lastSearch.current) return
    lastSearch.current = q
    setSearchText(q)
    if (q) setSearchOpen(true)
  }, [q])

  useEffect(() => {
    if (debounced === lastSearch.current) return
    lastSearch.current = debounced
    if (debounced === q) return
    setParams(
      (current) => {
        const next = new URLSearchParams(current)
        if (debounced) next.set('q', debounced)
        else next.delete('q')
        next.delete('page')
        return next
      },
      { replace: true },
    )
  }, [debounced, q, setParams])

  const setStatus = (value: CampaignFilter) => {
    setParams((current) => {
      const next = new URLSearchParams(current)
      if (value === 'all') next.delete('status')
      else next.set('status', value)
      next.delete('page')
      return next
    })
  }

  const toggleSearch = () => {
    if (searchOpen) setSearchText('')
    setSearchOpen(!searchOpen)
  }

  const totals = useQuery({
    queryKey: ['campaigns', 'counts', ''],
    queryFn: () => campaignCounts(''),
    refetchInterval: (query) => ((query.state.data?.sending ?? 0) > 0 ? 10_000 : false),
  })
  const counts = useQuery({
    queryKey: ['campaigns', 'counts', q],
    queryFn: () => campaignCounts(q),
    enabled: q !== '',
  })
  const filterCounts = q ? counts.data : totals.data

  const list = useQuery({
    queryKey: ['campaigns', 'list', status, q, page],
    queryFn: () => listCampaigns({ page, status, search: q }),
    placeholderData: keepPreviousData,
    refetchInterval: (query) => (query.state.data?.items.some((item) => item.status === 'sending') ? 5_000 : false),
  })

  const all = totals.data?.all ?? 0
  const sending = totals.data?.sending ?? 0
  const subtitle = totals.data
    ? [plural(all, 'campaign'), sending ? `${sending.toLocaleString()} sending` : ''].filter(Boolean).join(' · ')
    : undefined

  const filterOptions = FILTERS
    .filter((filter) => filter.value !== 'paused' || (filterCounts?.paused ?? 0) > 0 || status === 'paused')
    .map((filter) => ({ ...filter, count: filterCounts?.[filter.value] }))

  const items = (list.data?.items ?? []) as CampaignRow[]
  const nothingYet = totals.data?.all === 0 && !q
  const clearFilters = () => {
    setSearchText('')
    setSearchOpen(false)
    setParams(new URLSearchParams())
  }

  return (
    <>
      <PageHeader
        title="Campaigns"
        subtitle={subtitle}
        actions={
          <>
            <IconButton icon={searchOpen ? X : Search} label={searchOpen ? 'Close search' : 'Search campaigns'} onClick={toggleSearch} />
            <ButtonLink to="/campaigns/new" icon={Plus}>New</ButtonLink>
          </>
        }
      />

      {searchOpen && (
        <SearchField value={searchText} onChange={setSearchText} placeholder="Campaign name or subject" label="Search campaigns" />
      )}

      {!nothingYet && <FilterChips label="Filter by status" options={filterOptions} value={status} onChange={setStatus} />}

      {list.isPending ? (
        <Skeleton rows={5} />
      ) : list.isError ? (
        <ErrorState title="Couldn't load campaigns" error={list.error} onRetry={() => list.refetch()} retrying={list.isFetching} />
      ) : nothingYet ? (
        <EmptyState
          icon={Send}
          tone="sky"
          title="No campaigns yet"
          body="Write a message, pick your contacts and send it from your own Gmail."
          action={<ButtonLink to="/campaigns/new" icon={Plus}>New campaign</ButtonLink>}
        />
      ) : items.length === 0 ? (
        <EmptyState
          icon={SearchX}
          tone="muted"
          title="No campaigns match"
          body={q ? `Nothing found for "${q}".` : 'No campaigns have this status.'}
          action={<Button variant="secondary" onClick={clearFilters}>Show all campaigns</Button>}
        />
      ) : (
        <>
          <div className="flex flex-col gap-3 lg:hidden">
            {items.map((campaign) => (
              <CampaignCard key={campaign.id} campaign={campaign} />
            ))}
          </div>
          <CampaignTable campaigns={items} />
          <Pagination page={page} pageSize={PAGE_SIZE} total={list.data?.totalItems ?? 0} onPageChange={setPage} />
        </>
      )}
    </>
  )
}
