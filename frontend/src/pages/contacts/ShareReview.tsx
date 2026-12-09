import { useNavigate, useParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient, type UseQueryResult } from '@tanstack/react-query'
import { isAxiosError } from 'axios'
import toast from 'react-hot-toast'
import { Check, RotateCw, SearchX } from 'lucide-react'
import clsx from 'clsx'
import {
  ActionBar, Button, ButtonLink, Card, EmptyState, PageHeader, Pagination, Skeleton, StatTile, StatusPill,
} from '../../components/ui'
import { acceptShare, countAlreadyYours, declineShare, getShare, listSharedContacts } from '../../api/sharing'
import type { RecordPage } from '../../api/records'
import { apiMessage } from '../../lib/apiMessage'
import { confirmToast } from '../../lib/confirmToast'
import { plural, shortDate } from '../../lib/format'
import { PAGE_SIZE, usePageParam } from '../../lib/paging'
import { useAuthStore } from '../../store/auth'
import type { ContactShare, SharedContact } from '../../types'
import { ErrorState } from '../campaigns/campaignUi'
import { ShareStatusPill, firstName, personName, receivedResult, sentWhen } from './sharingUi'

function isNotFound(error: unknown): boolean {
  return isAxiosError(error) && error.response?.status === 404
}

export default function ShareReview() {
  const { id = '' } = useParams()
  const me = useAuthStore((state) => state.user?.id)
  const share = useQuery({
    queryKey: ['sharing', 'share', id],
    queryFn: () => getShare(id),
    retry: (failures, error) => !isNotFound(error) && failures < 1,
  })

  if (share.data && share.data.id === id) return <ShareDetail share={share.data} me={me} />

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-4 md:gap-6">
      <PageHeader title="Shared contacts" back="/contacts/sharing" />
      {share.isError ? (
        isNotFound(share.error) ? (
          <EmptyState
            icon={SearchX}
            tone="peach"
            title="Share not found"
            body="It may have been removed, or the link is wrong."
            action={<ButtonLink to="/contacts/sharing" variant="secondary">Back to sharing</ButtonLink>}
          />
        ) : (
          <ErrorState title="Couldn't load these contacts" error={share.error} onRetry={() => share.refetch()} retrying={share.isFetching} />
        )
      ) : (
        <Skeleton rows={4} height={76} />
      )}
    </div>
  )
}

function ShareDetail({ share, me }: { share: ContactShare; me: string | undefined }) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [page, setPage] = usePageParam()

  const isSender = share.sender === me
  const pending = share.status === 'pending'
  const reviewing = pending && share.recipient === me
  const from = personName(share.sender_user)
  const backTo = isSender ? '/contacts/sharing?tab=sent' : '/contacts/sharing'
  const note = share.note.trim()

  const contacts = useQuery({
    queryKey: ['sharing', 'contacts', share.id, page],
    queryFn: () => listSharedContacts(share.id, page),
    placeholderData: (previous, previousQuery) => (previousQuery?.queryKey[2] === share.id ? previous : undefined),
    enabled: pending,
  })
  const already = useQuery({
    queryKey: ['sharing', 'already', share.id],
    queryFn: () => countAlreadyYours(share.id),
    enabled: reviewing,
  })
  const alreadyCount = already.data
  const newCount = alreadyCount === undefined ? undefined : Math.max(share.total - alreadyCount, 0)

  const refreshSharing = () => {
    void queryClient.invalidateQueries({ queryKey: ['sharing'] })
    void queryClient.invalidateQueries({ queryKey: ['overview'] })
  }

  const accept = useMutation({
    mutationFn: () => acceptShare(share.id),
    onSuccess: ({ added, skipped }) => {
      const extra = skipped > 0 ? `, ${skipped.toLocaleString()} ${skipped === 1 ? 'was' : 'were'} already yours` : ''
      toast.success(`Added ${plural(added, 'contact')}${extra}`)
      void queryClient.invalidateQueries({ queryKey: ['contacts'] })
      refreshSharing()
      navigate('/contacts', { replace: true })
    },
    onError: (error) => {
      toast.error(apiMessage(error, "Couldn't add these contacts."))
      refreshSharing()
    },
  })

  const decline = useMutation({
    mutationFn: () => declineShare(share.id),
    onSuccess: () => {
      toast.success('Contacts declined')
      refreshSharing()
      navigate('/contacts/sharing', { replace: true })
    },
    onError: (error) => {
      toast.error(apiMessage(error, "Couldn't decline these contacts."))
      refreshSharing()
    },
  })

  const confirmDecline = () =>
    confirmToast({
      message: `Decline ${plural(share.total, 'contact')} from ${from}? They won't be added to your contacts.`,
      confirmText: 'Decline',
      onConfirm: () => decline.mutate(),
    })

  const changePage = (next: number) => {
    setPage(next)
    window.scrollTo({ top: 0 })
  }

  const busy = accept.isPending || decline.isPending

  const side = (
    <>
      {note && (
        <section aria-label="Note" className="flex flex-col gap-1.5 rounded-tile bg-card px-4 py-3.5 shadow-clay-sm">
          <span className="text-xs font-extrabold uppercase tracking-[.06em] text-primary">
            {isSender ? 'Your note' : `Note from ${firstName(from)}`}
          </span>
          <p className="whitespace-pre-line break-words text-[15px] leading-relaxed">{note}</p>
        </section>
      )}
      {reviewing ? (
        <div className="grid grid-cols-2 gap-3">
          {already.isError ? (
            <div className="col-span-2 flex items-center gap-3 rounded-tile bg-card p-3.5 shadow-clay-sm">
              <span className="flex-1 text-sm font-bold text-muted-foreground">
                {apiMessage(already.error, "Couldn't check which contacts you already have.")}
              </span>
              <Button size="sm" variant="secondary" icon={RotateCw} onClick={() => already.refetch()} disabled={already.isFetching}>
                Retry
              </Button>
            </div>
          ) : alreadyCount === undefined || newCount === undefined ? (
            <>
              <Skeleton rows={1} height={92} />
              <Skeleton rows={1} height={92} />
            </>
          ) : (
            <>
              <StatTile tone="mint" value={newCount.toLocaleString()} label={newCount === 1 ? 'New contact' : 'New contacts'} />
              <StatTile tone="butter" value={alreadyCount.toLocaleString()} label="Already in your contacts" />
            </>
          )}
        </div>
      ) : (
        <SummaryCard share={share} isSender={isSender} backTo={backTo} />
      )}
    </>
  )

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-4 md:gap-6">
      <PageHeader
        title={isSender ? `To ${personName(share.recipient_user)}` : `From ${from}`}
        subtitle={`${plural(share.total, 'contact')} · ${sentWhen(share.created)}`}
        back={backTo}
      />

      {pending ? (
        <div className="grid grid-cols-1 gap-4 md:gap-6 lg:grid-cols-5 lg:items-start">
          <div className="flex flex-col gap-4 lg:col-span-2">{side}</div>
          <div className="flex flex-col gap-4 lg:col-span-3">
            <ContactList
              query={contacts}
              showAlready={reviewing}
              page={page}
              onPageChange={changePage}
            />
          </div>
        </div>
      ) : (
        <div className="flex w-full flex-col gap-4 lg:max-w-3xl">{side}</div>
      )}

      {reviewing && (
        <ActionBar>
          <Button variant="secondary" size="lg" onClick={confirmDecline} disabled={busy}>
            {decline.isPending ? 'Declining…' : 'Decline'}
          </Button>
          <Button
            size="lg"
            icon={newCount === 0 ? undefined : Check}
            onClick={() => accept.mutate()}
            disabled={busy || newCount === 0}
            className="flex-1 md:flex-none"
          >
            {accept.isPending
              ? 'Adding…'
              : newCount === 0
                ? 'Nothing new to add'
                : newCount === undefined
                  ? 'Accept contacts'
                  : `Accept ${plural(newCount, 'contact')}`}
          </Button>
        </ActionBar>
      )}
    </div>
  )
}

function ContactList({
  query, showAlready, page, onPageChange,
}: {
  query: UseQueryResult<RecordPage<SharedContact>>
  showAlready: boolean
  page: number
  onPageChange: (page: number) => void
}) {
  if (query.isPending) return <Skeleton rows={5} height={56} />
  if (query.isError && !query.data) {
    return <ErrorState title="Couldn't load the contacts" error={query.error} onRetry={() => query.refetch()} retrying={query.isFetching} />
  }
  const data = query.data
  if (!data || data.totalItems === 0) {
    return (
      <Card variant="soft">
        <p className="text-center text-sm text-muted-foreground">There are no contacts left in this share.</p>
      </Card>
    )
  }
  return (
    <section
      aria-label="Contacts in this share"
      aria-busy={query.isFetching}
      className={clsx('flex flex-col gap-4 transition-opacity md:gap-5', query.isPlaceholderData && 'opacity-60')}
    >
      <Card padded={false} className="px-4 py-0.5 md:px-5">
        <ul className="flex flex-col divide-y-2 divide-muted">
          {data.items.map((contact) => (
            <li key={contact.id} className="flex items-center gap-3 py-3">
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="truncate text-[15px] font-extrabold">{contact.name || contact.email}</span>
                <span className="truncate text-[13px] text-muted-foreground">
                  {[contact.company, contact.email].filter(Boolean).join(' · ')}
                </span>
              </span>
              {showAlready && contact.already_yours && <StatusPill tone="butter">Already yours</StatusPill>}
            </li>
          ))}
        </ul>
      </Card>
      <Pagination page={page} pageSize={PAGE_SIZE} total={data.totalItems} onPageChange={onPageChange} />
    </section>
  )
}

function SummaryCard({ share, isSender, backTo }: { share: ContactShare; isSender: boolean; backTo: string }) {
  const from = firstName(personName(share.sender_user))
  const to = firstName(personName(share.recipient_user))
  const answered = shortDate(share.answered)

  let headline: string
  let detail = ''
  switch (share.status) {
    case 'pending':
      headline = `Waiting for ${to}`
      detail = `${to} hasn't answered yet. You can cancel it from Sharing while it's waiting.`
      break
    case 'accepted':
      headline = isSender ? `${to} accepted` : 'You accepted these contacts'
      detail = [isSender ? `${share.added.toLocaleString()} added` : receivedResult(share), answered].filter(Boolean).join(' · ')
      break
    case 'declined':
      headline = isSender ? `${to} declined` : 'You declined these contacts'
      detail = answered
      break
    default:
      headline = isSender ? 'You cancelled this share' : `${from} cancelled this share`
      detail = answered
  }

  const acceptedByMe = share.status === 'accepted' && !isSender

  return (
    <Card className="flex flex-col gap-3">
      <div className="flex items-start gap-3">
        <h2 className="min-w-0 flex-1 font-display text-lg font-semibold leading-snug">{headline}</h2>
        <ShareStatusPill status={share.status} />
      </div>
      {detail && <p className="text-sm font-bold">{detail}</p>}
      {share.status !== 'pending' && (
        <p className="text-[13px] leading-relaxed text-muted-foreground">The list of contacts is removed once a share is answered.</p>
      )}
      {acceptedByMe ? (
        <ButtonLink to="/contacts" variant="secondary" className="self-start">Open contacts</ButtonLink>
      ) : (
        <ButtonLink to={backTo} variant="secondary" className="self-start">Back to sharing</ButtonLink>
      )}
    </Card>
  )
}
