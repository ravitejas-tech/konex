import { useEffect, useRef } from 'react'
import { Link, Navigate, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import { Inbox, Pause, Play, RotateCcw, Trash2 } from 'lucide-react'
import {
  Button, Card, EmptyState, IconButton, PageHeader, Pagination, ProgressRing, Segmented, Skeleton, StatusPill,
} from '../../components/ui'
import {
  campaignProgress, deleteCampaign, getCampaign, listRecipients, pauseCampaign, resumeCampaign, retryCampaign,
  sendCampaign, type CampaignDetail as Detail, type RecipientFilter,
} from '../../api/campaigns'
import { apiMessage } from '../../lib/apiMessage'
import { confirmToast } from '../../lib/confirmToast'
import { dateTime, parseDate, plural, shortTime } from '../../lib/format'
import { formatCount } from '../../lib/formatCount'
import { PAGE_SIZE, usePageParam } from '../../lib/paging'
import { CAMPAIGN_STATUS } from '../../lib/tones'
import type { CampaignRecipient } from '../../types'
import { ErrorState, RecipientIcon, when, type RecipientState } from './campaignUi'

type RecipientRow = CampaignRecipient & { failed_at?: string | null }

const FILTERS: RecipientFilter[] = ['all', 'sent', 'failed', 'waiting']

function isRecipientFilter(value: string | null): value is RecipientFilter {
  return FILTERS.includes(value as RecipientFilter)
}

function recipientState(row: RecipientRow): RecipientState {
  return row.sent ? 'sent' : row.failed ? 'failed' : 'waiting'
}

function recipientTime(row: RecipientRow): string {
  return row.sent ? when(row.sent_at) : row.failed ? when(row.failed_at) : ''
}

function statusLine(campaign: Detail): string {
  switch (campaign.status) {
    case 'sending': {
      const next = parseDate(campaign.next_batch_at)
      return next && next.getTime() > Date.now() ? `Next batch at ${shortTime(campaign.next_batch_at)}` : 'Sending now'
    }
    case 'paused':
      return 'Paused. Resume to keep sending.'
    case 'completed':
      return campaign.sent_at ? `Finished ${dateTime(campaign.sent_at)}` : 'Finished'
    case 'failed':
      return 'Sending stopped'
    default:
      return ''
  }
}

function Count({ label, value, danger }: { label: string; value: number; danger?: boolean }) {
  return (
    <div className="flex items-center justify-between text-sm">
      <span className="font-bold text-muted-foreground">{label}</span>
      <strong className={danger && value > 0 ? 'text-destructive' : undefined}>{value.toLocaleString()}</strong>
    </div>
  )
}

function RecipientDetail({ row }: { row: RecipientRow }) {
  if (row.failed) return <span className="font-bold text-destructive">{row.error_message || 'Not delivered'}</span>
  if (row.sent) return <span>{row.email}</span>
  return <span>Waiting for the next batch</span>
}

export default function CampaignDetail() {
  const { id = '' } = useParams()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [params, setParams] = useSearchParams()
  const [page, setPage] = usePageParam()
  const rawFilter = params.get('show')
  const filter: RecipientFilter = isRecipientFilter(rawFilter) ? rawFilter : 'all'

  const query = useQuery({
    queryKey: ['campaigns', 'detail', id],
    queryFn: () => getCampaign(id),
    refetchInterval: (q) => (q.state.data?.status === 'sending' ? 3_000 : false),
  })
  const campaign = query.data
  const sending = campaign?.status === 'sending'

  const recipients = useQuery({
    queryKey: ['campaigns', 'recipients', id, filter, page],
    queryFn: () => listRecipients(id, { page, filter }),
    placeholderData: keepPreviousData,
    enabled: !!campaign && campaign.status !== 'draft',
    refetchInterval: sending ? 3_000 : false,
  })

  const lastStatus = useRef(campaign?.status)
  useEffect(() => {
    if (!campaign) return
    if (lastStatus.current && lastStatus.current !== campaign.status) {
      void queryClient.invalidateQueries({ queryKey: ['campaigns', 'recipients', id] })
      void queryClient.invalidateQueries({ queryKey: ['campaigns', 'list'] })
      void queryClient.invalidateQueries({ queryKey: ['campaigns', 'counts'] })
    }
    lastStatus.current = campaign.status
  }, [campaign, id, queryClient])

  const refresh = () => queryClient.invalidateQueries({ queryKey: ['campaigns'] })

  const action = useMutation({
    mutationFn: async (kind: 'pause' | 'resume' | 'continue' | 'rerun') => {
      if (kind === 'pause') await pauseCampaign(id)
      else if (kind === 'resume') await resumeCampaign(id)
      else if (kind === 'continue') await sendCampaign(id)
      else await retryCampaign(id)
      return kind
    },
    onSuccess: (kind) => {
      toast.success(kind === 'pause' ? 'Campaign paused' : kind === 'resume' ? 'Sending again' : 'Retrying now')
      void refresh()
    },
    onError: (error) => toast.error(apiMessage(error, "Couldn't update the campaign.")),
  })

  const remove = useMutation({
    mutationFn: () => deleteCampaign(id),
    onSuccess: () => {
      toast.success('Campaign deleted')
      navigate('/campaigns', { replace: true })
      queryClient.removeQueries({ queryKey: ['campaigns', 'detail', id] })
      queryClient.removeQueries({ queryKey: ['campaigns', 'recipients', id] })
      void queryClient.invalidateQueries({ queryKey: ['campaigns'] })
    },
    onError: (error) => toast.error(apiMessage(error, "Couldn't delete the campaign.")),
  })

  const setFilter = (value: RecipientFilter) => {
    setParams((current) => {
      const next = new URLSearchParams(current)
      if (value === 'all') next.delete('show')
      else next.set('show', value)
      next.delete('page')
      return next
    })
  }

  if (query.isPending) {
    return (
      <>
        <PageHeader back="/campaigns" title="Campaign" />
        <Skeleton rows={1} height={190} />
        <Skeleton rows={4} height={56} />
      </>
    )
  }

  if (query.isError) {
    return (
      <>
        <PageHeader back="/campaigns" title="Campaign" />
        <ErrorState title="Couldn't load this campaign" error={query.error} onRetry={() => query.refetch()} retrying={query.isFetching} />
      </>
    )
  }

  const c = query.data
  if (c.status === 'draft') return <Navigate to={`/campaigns/new?draft=${encodeURIComponent(c.id)}`} replace />

  const status = CAMPAIGN_STATUS[c.status]
  const waiting = Math.max(0, c.total_recipients - c.total_sent - c.total_failed)
  const progress = campaignProgress(c)
  const busy = action.isPending || remove.isPending

  const confirmRetry = () =>
    confirmToast({
      message: c.total_failed > 0
        ? `Send again to the ${plural(c.total_failed, 'contact')} that failed${waiting > 0 ? ` and the ${waiting.toLocaleString()} still waiting` : ''}? Nobody who got it will get it twice.`
        : `Carry on sending to the ${plural(waiting, 'contact')} still waiting?`,
      confirmText: c.total_failed > 0 ? 'Retry failed' : 'Try again',
      variant: 'info',
      onConfirm: () => action.mutate(c.total_failed > 0 ? 'rerun' : 'continue'),
    })

  const confirmDelete = () =>
    confirmToast({
      message: `Delete "${c.name}"? Its contact list and sending history will be lost.`,
      confirmText: 'Delete campaign',
      onConfirm: () => remove.mutate(),
    })

  const filterOptions = [
    { value: 'all' as const, label: 'All', count: c.total_recipients },
    { value: 'sent' as const, label: 'Sent', count: c.total_sent },
    { value: 'failed' as const, label: 'Failed', count: c.total_failed },
    { value: 'waiting' as const, label: 'Waiting', count: waiting },
  ]
    .filter((option) => option.value === 'all' || option.value === 'sent' || option.count > 0 || option.value === filter)
    .map((option) => ({ ...option, label: `${option.label} · ${formatCount(option.count)}`, count: undefined }))

  const rows = (recipients.data?.items ?? []) as RecipientRow[]
  const reconnectHint = c.status === 'failed' && /gmail|token|reconnect|auth|grant/i.test(c.error_message || '')

  return (
    <>
      <PageHeader
        back="/campaigns"
        title={c.name}
        actions={
          c.status !== 'sending' ? (
            <IconButton icon={Trash2} label="Delete campaign" variant="danger" onClick={confirmDelete} disabled={busy} />
          ) : undefined
        }
      />

      <Card className="flex flex-col gap-3.5 md:p-6">
        <div className="flex items-center gap-[18px] md:gap-8">
          <ProgressRing value={progress} size={100} caption="sent" />
          <div className="flex flex-1 flex-col gap-2 md:max-w-xs">
            <Count label="Sent" value={c.total_sent} />
            <Count label="Failed" value={c.total_failed} danger />
            <Count label="Waiting" value={waiting} />
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <StatusPill tone={status.tone}>{status.label}</StatusPill>
          <span className="min-w-0 flex-1 text-[13px] text-muted-foreground">{statusLine(c)}</span>
          {c.status === 'sending' && (
            <Button variant="secondary" size="sm" icon={Pause} onClick={() => action.mutate('pause')} disabled={busy}>
              {action.isPending ? 'Pausing…' : 'Pause'}
            </Button>
          )}
          {c.status === 'paused' && (
            <Button size="sm" icon={Play} onClick={() => action.mutate('resume')} disabled={busy}>
              {action.isPending ? 'Resuming…' : 'Resume'}
            </Button>
          )}
          {((c.status === 'failed' && (c.total_failed > 0 || waiting > 0)) || (c.status === 'completed' && c.total_failed > 0)) && (
            <Button variant="secondary" size="sm" icon={RotateCcw} onClick={confirmRetry} disabled={busy}>
              {c.total_failed > 0 ? 'Retry failed' : 'Try again'}
            </Button>
          )}
        </div>
        {c.status === 'failed' && c.error_message && (
          <div className="rounded-tile bg-tone-rose px-4 py-3 text-sm font-bold text-tone-rose-ink shadow-tile [overflow-wrap:anywhere]">
            {c.error_message}
            {reconnectHint && (
              <>
                {' '}
                <Link to="/settings/accounts" className="underline">Check Email accounts</Link>
              </>
            )}
          </div>
        )}
      </Card>

      <Segmented
        label="Show recipients"
        options={filterOptions}
        value={filter}
        onChange={setFilter}
        className={filterOptions.length > 3 ? '[&>button]:px-1 [&>button]:text-xs' : undefined}
      />

      {recipients.isPending ? (
        <Skeleton rows={4} height={56} />
      ) : recipients.isError ? (
        <ErrorState title="Couldn't load the contacts" error={recipients.error} onRetry={() => recipients.refetch()} retrying={recipients.isFetching} />
      ) : rows.length === 0 ? (
        <EmptyState
          icon={Inbox}
          tone="muted"
          title={filter === 'failed' ? 'Nothing failed' : filter === 'waiting' ? 'Nobody waiting' : filter === 'sent' ? 'Nothing sent yet' : 'No contacts'}
          action={filter !== 'all' ? <Button variant="secondary" onClick={() => setFilter('all')}>Show everyone</Button> : undefined}
        />
      ) : (
        <>
          <Card padded={false} className="flex flex-col px-4 py-0.5 lg:hidden">
            <ul className="flex flex-col divide-y-2 divide-muted">
              {rows.map((row) => (
                <li key={row.id} className="flex items-center gap-3 py-[11px]">
                  <RecipientIcon state={recipientState(row)} />
                  <span className="flex min-w-0 flex-1 flex-col gap-px">
                    <span className="truncate text-sm font-extrabold">{row.name || row.email}</span>
                    <span className="truncate text-xs text-muted-foreground">
                      <RecipientDetail row={row} />
                    </span>
                  </span>
                  {recipientTime(row) && <span className="shrink-0 text-xs font-bold text-muted-foreground">{recipientTime(row)}</span>}
                </li>
              ))}
            </ul>
          </Card>

          <Card padded={false} className="hidden overflow-hidden lg:block">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="text-xs font-extrabold uppercase tracking-wide text-muted-foreground">
                  <th scope="col" className="px-5 py-3.5">Contact</th>
                  <th scope="col" className="px-3 py-3.5">Email</th>
                  <th scope="col" className="px-3 py-3.5">Status</th>
                  <th scope="col" className="px-5 py-3.5 text-right">Time</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => {
                  const state = recipientState(row)
                  return (
                    <tr key={row.id} className="border-t-2 border-muted align-middle">
                      <td className="max-w-0 px-5 py-3">
                        <div className="flex items-center gap-3">
                          <RecipientIcon state={state} />
                          <span className="truncate font-extrabold">{row.name || row.email}</span>
                        </div>
                      </td>
                      <td className="max-w-0 truncate px-3 py-3 text-muted-foreground">{row.email}</td>
                      <td className="max-w-0 px-3 py-3">
                        {state === 'sent' ? (
                          <StatusPill tone="mint">Sent</StatusPill>
                        ) : state === 'failed' ? (
                          <div className="flex min-w-0 items-center gap-2">
                            <StatusPill tone="rose">Failed</StatusPill>
                            <span className="truncate text-[13px] font-bold text-destructive" title={row.error_message}>
                              {row.error_message}
                            </span>
                          </div>
                        ) : (
                          <StatusPill tone="muted">Waiting</StatusPill>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-5 py-3 text-right text-[13px] font-bold text-muted-foreground">
                        {recipientTime(row) || '—'}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </Card>

          <Pagination page={page} pageSize={PAGE_SIZE} total={recipients.data?.totalItems ?? 0} onPageChange={setPage} />
        </>
      )}
    </>
  )
}
