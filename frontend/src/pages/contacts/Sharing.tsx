import { useCallback, useEffect, type ReactNode } from 'react'
import { useSearchParams } from 'react-router-dom'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import { Forward, Inbox } from 'lucide-react'
import clsx from 'clsx'
import {
  Avatar, Button, ButtonLink, EmptyState, PageHeader, Pagination, Segmented, Skeleton,
} from '../../components/ui'
import {
  cancelShare, countPendingShares, countSentShares, declineShare, listPendingShares, listShareHistory, type ShareBox,
} from '../../api/sharing'
import type { RecordPage } from '../../api/records'
import { apiMessage } from '../../lib/apiMessage'
import { confirmToast } from '../../lib/confirmToast'
import { plural, shortDate } from '../../lib/format'
import { PAGE_SIZE, usePageParam } from '../../lib/paging'
import type { ContactShare } from '../../types'
import { ErrorState } from '../campaigns/campaignUi'
import {
  SECTION_LABEL, ShareStatusPill, firstName, personName, receivedResult, sentResult, sentWhen,
} from './sharingUi'

function useTabParam(): [ShareBox, (tab: ShareBox) => void] {
  const [params, setParams] = useSearchParams()
  const tab: ShareBox = params.get('tab') === 'sent' ? 'sent' : 'received'
  const setTab = useCallback(
    (next: ShareBox) => {
      setParams(
        (current) => {
          const updated = new URLSearchParams(current)
          if (next === 'received') updated.delete('tab')
          else updated.set('tab', next)
          updated.delete('page')
          return updated
        },
        { replace: true },
      )
    },
    [setParams],
  )
  return [tab, setTab]
}

function useHistory(box: ShareBox) {
  const [page, setPage] = usePageParam()
  const history = useQuery({
    queryKey: ['sharing', 'history', box, page],
    queryFn: () => listShareHistory(box, page),
    placeholderData: keepPreviousData,
  })
  const data = history.data
  useEffect(() => {
    if (!data || history.isPlaceholderData) return
    if (data.items.length === 0 && data.totalItems > 0 && page > data.totalPages) setPage(data.totalPages)
  }, [data, history.isPlaceholderData, page, setPage])
  const changePage = (next: number) => {
    setPage(next)
    window.scrollTo({ top: 0 })
  }
  return { history, page, changePage }
}

function useShareActions() {
  const queryClient = useQueryClient()
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['sharing'] })
    void queryClient.invalidateQueries({ queryKey: ['overview'] })
  }
  const decline = useMutation({
    mutationFn: (share: ContactShare) => declineShare(share.id),
    onSuccess: () => toast.success('Contacts declined'),
    onError: (error) => toast.error(apiMessage(error, "Couldn't decline these contacts.")),
    onSettled: refresh,
  })
  const cancel = useMutation({
    mutationFn: (share: ContactShare) => cancelShare(share.id),
    onSuccess: () => toast.success('Share cancelled'),
    onError: (error) => toast.error(apiMessage(error, "Couldn't cancel this share.")),
    onSettled: refresh,
  })
  const confirmDecline = (share: ContactShare) =>
    confirmToast({
      message: `Decline ${plural(share.total, 'contact')} from ${personName(share.sender_user)}? They won't be added to your contacts.`,
      confirmText: 'Decline',
      onConfirm: () => decline.mutate(share),
    })
  const confirmCancel = (share: ContactShare) => {
    const to = personName(share.recipient_user)
    confirmToast({
      message: `Cancel sending ${plural(share.total, 'contact')} to ${to}? ${firstName(to)} won't be able to add them.`,
      confirmText: 'Cancel share',
      cancelText: 'Keep it',
      onConfirm: () => cancel.mutate(share),
    })
  }
  return {
    confirmDecline,
    confirmCancel,
    declining: (id: string) => decline.isPending && decline.variables?.id === id,
    cancelling: (id: string) => cancel.isPending && cancel.variables?.id === id,
  }
}

type ShareActions = ReturnType<typeof useShareActions>

export default function Sharing() {
  const [tab, setTab] = useTabParam()
  const actions = useShareActions()
  const pendingCount = useQuery({ queryKey: ['sharing', 'pending-count'], queryFn: countPendingShares })
  const sentCount = useQuery({ queryKey: ['sharing', 'sent-count'], queryFn: countSentShares })

  return (
    <>
      <PageHeader
        title="Sharing"
        subtitle="Send contacts to someone on your team"
        back="/contacts"
        actions={<ButtonLink to="/contacts/share" icon={Forward}>Share</ButtonLink>}
      />
      <Segmented
        label="Shared contacts"
        value={tab}
        onChange={setTab}
        className="md:max-w-md"
        options={[
          { value: 'received', label: 'Received', count: pendingCount.data },
          { value: 'sent', label: 'Sent', count: sentCount.data },
        ]}
      />
      {tab === 'received' ? <ReceivedTab actions={actions} /> : <SentTab actions={actions} />}
    </>
  )
}

function ReceivedTab({ actions }: { actions: ShareActions }) {
  const pending = useQuery({ queryKey: ['sharing', 'pending'], queryFn: listPendingShares })
  const { history, page, changePage } = useHistory('received')

  if (pending.isPending || history.isPending) return <Skeleton rows={3} height={84} />
  if (pending.isError) {
    return <ErrorState title="Couldn't load shared contacts" error={pending.error} onRetry={() => pending.refetch()} retrying={pending.isFetching} />
  }
  if (history.isError && !history.data) {
    return <ErrorState title="Couldn't load shared contacts" error={history.error} onRetry={() => history.refetch()} retrying={history.isFetching} />
  }

  const waiting = pending.data
  const past = history.data
  if (waiting.length === 0 && past.totalItems === 0) {
    return (
      <EmptyState
        icon={Inbox}
        tone="peach"
        title="Nothing received yet"
        body="When someone on your team sends you contacts, you review them here before they're added."
        action={<ButtonLink to="/contacts/share" icon={Forward}>Share your contacts</ButtonLink>}
      />
    )
  }

  return (
    <>
      {waiting.length > 0 && (
        <section aria-labelledby="sharing-waiting" className="flex flex-col gap-3">
          <h2 id="sharing-waiting" className={SECTION_LABEL}>Waiting for you</h2>
          <div className="grid grid-cols-1 gap-3 md:gap-4 lg:grid-cols-2 2xl:grid-cols-3">
            {waiting.map((share) => (
              <PendingCard
                key={share.id}
                share={share}
                declining={actions.declining(share.id)}
                onDecline={() => actions.confirmDecline(share)}
              />
            ))}
          </div>
        </section>
      )}
      {past.totalItems > 0 && (
        <section aria-labelledby="sharing-earlier" className="flex flex-col gap-3">
          <h2 id="sharing-earlier" className={clsx(SECTION_LABEL, waiting.length > 0 && 'mt-1')}>Earlier</h2>
          <PagedList data={past} stale={history.isPlaceholderData} busy={history.isFetching} page={page} onPageChange={changePage}>
            <ul className="flex flex-col gap-2.5 md:hidden">
              {past.items.map((share) => (
                <li key={share.id}>
                  <ReceivedRow share={share} />
                </li>
              ))}
            </ul>
            <ShareTable
              columns={['From', 'Contacts', 'Sent', 'Result', 'Status']}
              rows={past.items.map((share) => ({
                id: share.id,
                person: personName(share.sender_user),
                count: share.total,
                date: shortDate(share.created),
                result: receivedResult(share),
                status: <ShareStatusPill status={share.status} />,
              }))}
            />
          </PagedList>
        </section>
      )}
    </>
  )
}

function SentTab({ actions }: { actions: ShareActions }) {
  const { history, page, changePage } = useHistory('sent')

  if (history.isPending) return <Skeleton rows={3} height={84} />
  if (history.isError && !history.data) {
    return <ErrorState title="Couldn't load shared contacts" error={history.error} onRetry={() => history.refetch()} retrying={history.isFetching} />
  }

  const data = history.data
  if (data.totalItems === 0) {
    return (
      <EmptyState
        icon={Forward}
        tone="peach"
        title="You haven't shared any contacts"
        body="Pick contacts and send them to someone on your team. They get their own copy."
        action={<ButtonLink to="/contacts/share" icon={Forward}>Share contacts</ButtonLink>}
      />
    )
  }

  return (
    <>
      <PagedList data={data} stale={history.isPlaceholderData} busy={history.isFetching} page={page} onPageChange={changePage}>
        <ul className="flex flex-col gap-2.5 md:hidden">
          {data.items.map((share) => (
            <li key={share.id}>
              <SentRow share={share} cancelling={actions.cancelling(share.id)} onCancel={() => actions.confirmCancel(share)} />
            </li>
          ))}
        </ul>
        <ShareTable
          columns={['To', 'Contacts', 'Sent', 'Result', 'Status']}
          rows={data.items.map((share) => ({
            id: share.id,
            person: personName(share.recipient_user),
            count: share.total,
            date: share.status === 'pending' ? sentWhen(share.created) : shortDate(share.created),
            result: sentResult(share),
            status: (
              <span className="inline-flex items-center gap-3">
                <ShareStatusPill status={share.status} />
                {share.status === 'pending' && (
                  <Button
                    variant="danger"
                    size="sm"
                    onClick={() => actions.confirmCancel(share)}
                    disabled={actions.cancelling(share.id)}
                  >
                    {actions.cancelling(share.id) ? 'Cancelling…' : 'Cancel'}
                  </Button>
                )}
              </span>
            ),
          }))}
        />
      </PagedList>
      <p className="text-center text-[13px] leading-relaxed text-muted-foreground">
        People get their own copy when they accept. Your contacts stay as they are.
      </p>
    </>
  )
}

function PagedList({
  data, stale, busy, page, onPageChange, children,
}: {
  data: RecordPage<ContactShare>
  stale: boolean
  busy: boolean
  page: number
  onPageChange: (page: number) => void
  children: ReactNode
}) {
  return (
    <div aria-busy={busy} className={clsx('flex flex-col gap-4 transition-opacity md:gap-5', stale && 'opacity-60')}>
      {children}
      <Pagination page={page} pageSize={PAGE_SIZE} total={data.totalItems} onPageChange={onPageChange} />
    </div>
  )
}

function PendingCard({ share, declining, onDecline }: { share: ContactShare; declining: boolean; onDecline: () => void }) {
  const from = personName(share.sender_user)
  const note = share.note.trim()
  return (
    <section
      aria-label={`${from} sent you ${plural(share.total, 'contact')}`}
      className="flex flex-col gap-3 rounded-[26px] bg-tone-peach p-4 shadow-tile"
    >
      <div className="flex items-center gap-3">
        <Avatar name={from} />
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="truncate text-[15px] font-extrabold">{from}</span>
          <span className="truncate text-[13px] text-tone-peach-ink">
            Sent you {plural(share.total, 'contact')} · {sentWhen(share.created)}
          </span>
        </span>
      </div>
      {note && (
        <p className="whitespace-pre-line break-words rounded-control bg-white/70 px-3.5 py-3 text-sm leading-relaxed">{note}</p>
      )}
      <div className="mt-auto flex gap-2.5">
        <Button variant="secondary" onClick={onDecline} disabled={declining}>
          {declining ? 'Declining…' : 'Decline'}
        </Button>
        <ButtonLink to={`/contacts/shared/${share.id}`} className="flex-1">
          Review {plural(share.total, 'contact')}
        </ButtonLink>
      </div>
    </section>
  )
}

function ReceivedRow({ share }: { share: ContactShare }) {
  const from = personName(share.sender_user)
  const line = [shortDate(share.created), receivedResult(share)].filter(Boolean).join(' · ')
  return (
    <div className="flex items-center gap-3 rounded-tile bg-card px-3.5 py-3 shadow-clay-sm">
      <Avatar name={from} />
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="truncate text-[15px] font-extrabold">{from} · {plural(share.total, 'contact')}</span>
        <span className="truncate text-[13px] text-muted-foreground">{line}</span>
      </span>
      <ShareStatusPill status={share.status} />
    </div>
  )
}

function SentRow({ share, cancelling, onCancel }: { share: ContactShare; cancelling: boolean; onCancel: () => void }) {
  const to = personName(share.recipient_user)
  const pending = share.status === 'pending'
  const date = pending ? sentWhen(share.created) : shortDate(share.created)
  const line = [plural(share.total, 'contact'), date, pending ? '' : sentResult(share)].filter(Boolean).join(' · ')
  return (
    <div className="flex flex-col gap-2.5 rounded-tile bg-card px-3.5 py-3 shadow-clay-sm">
      <div className="flex items-center gap-3">
        <Avatar name={to} />
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="truncate text-[15px] font-extrabold">To {to}</span>
          <span className="truncate text-[13px] text-muted-foreground">{line}</span>
        </span>
        <ShareStatusPill status={share.status} />
      </div>
      {pending && (
        <div className="flex items-center justify-between gap-2.5 border-t-2 border-muted pt-2.5">
          <span className="min-w-0 truncate text-[13px] text-muted-foreground">{sentResult(share)}</span>
          <Button variant="danger" size="sm" onClick={onCancel} disabled={cancelling}>
            {cancelling ? 'Cancelling…' : 'Cancel'}
          </Button>
        </div>
      )}
    </div>
  )
}

interface ShareTableRow {
  id: string
  person: string
  count: number
  date: string
  result: string
  status: ReactNode
}

function ShareTable({ columns, rows }: { columns: string[]; rows: ShareTableRow[] }) {
  return (
    <div className="hidden overflow-hidden rounded-card bg-card shadow-clay md:block">
      <table className="w-full table-fixed text-left text-sm">
        <thead>
          <tr className="text-[13px] font-extrabold text-muted-foreground">
            <th scope="col" className="w-[28%] px-5 py-3.5">{columns[0]}</th>
            <th scope="col" className="w-[12%] px-3 py-3.5">{columns[1]}</th>
            <th scope="col" className="w-[16%] px-3 py-3.5">{columns[2]}</th>
            <th scope="col" className="w-[24%] px-3 py-3.5">{columns[3]}</th>
            <th scope="col" className="w-[20%] px-5 py-3.5 text-right">{columns[4]}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id} className="border-t-2 border-muted">
              <td className="px-5 py-3">
                <span className="flex min-w-0 items-center gap-3 font-extrabold">
                  <Avatar name={row.person} size={36} />
                  <span className="truncate">{row.person}</span>
                </span>
              </td>
              <td className="truncate px-3 py-3">{row.count.toLocaleString()}</td>
              <td className="truncate px-3 py-3 text-muted-foreground">{row.date}</td>
              <td className="truncate px-3 py-3">{row.result || <span className="text-muted-foreground">—</span>}</td>
              <td className="px-5 py-3 text-right">{row.status}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
