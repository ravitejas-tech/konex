import { useEffect, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { ChevronRight, Forward, Inbox, Plus, RotateCw, SearchX, TriangleAlert, Upload, Users } from 'lucide-react'
import clsx from 'clsx'
import {
  Avatar,
  Button,
  ButtonLink,
  EmptyState,
  IconLink,
  PageHeader,
  Pagination,
  SearchField,
  Skeleton,
} from '../../components/ui'
import { countContacts, listContacts } from '../../api/contacts'
import { countPendingShares, listPendingShares } from '../../api/sharing'
import { apiMessage } from '../../lib/apiMessage'
import { plural, shortDate } from '../../lib/format'
import { PAGE_SIZE, usePageParam } from '../../lib/paging'
import { useDebounced } from '../../lib/useDebounced'
import type { Contact, ContactShare } from '../../types'
import { personName } from './sharingUi'

const SHARING_REFRESH_MS = 60_000

function ContactRow({ contact, from }: { contact: Contact; from: string }) {
  const details = [contact.email, contact.phone].filter(Boolean).join(' · ')
  return (
    <Link
      to={`/contacts/${contact.id}`}
      state={{ from }}
      className="flex items-center gap-3 rounded-tile bg-card px-3.5 py-3 shadow-clay-sm transition hover:bg-secondary focus-ring"
    >
      <Avatar name={contact.name} />
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="truncate text-[15px] font-extrabold">{contact.name}</span>
        {contact.company && <span className="truncate text-[13px] text-muted-foreground">{contact.company}</span>}
        <span className="truncate text-[13px] text-muted-foreground">{details}</span>
      </span>
    </Link>
  )
}

function ContactTable({ contacts, from }: { contacts: Contact[]; from: string }) {
  const navigate = useNavigate()
  return (
    <div className="hidden overflow-hidden rounded-card bg-card shadow-clay lg:block">
      <table className="w-full table-fixed text-left text-sm">
        <thead>
          <tr className="text-[13px] font-extrabold text-muted-foreground">
            <th scope="col" className="w-[28%] px-5 py-3.5">Name</th>
            <th scope="col" className="w-[28%] px-3 py-3.5">Email</th>
            <th scope="col" className="w-[16%] px-3 py-3.5">Phone</th>
            <th scope="col" className="w-[18%] px-3 py-3.5">Company</th>
            <th scope="col" className="w-[10%] px-5 py-3.5 text-right">Added</th>
          </tr>
        </thead>
        <tbody>
          {contacts.map((contact) => (
            <tr
              key={contact.id}
              onClick={() => navigate(`/contacts/${contact.id}`, { state: { from } })}
              className="cursor-pointer border-t-2 border-muted transition hover:bg-secondary"
            >
              <td className="px-5 py-3">
                <Link
                  to={`/contacts/${contact.id}`}
                  state={{ from }}
                  onClick={(event) => event.stopPropagation()}
                  className="flex min-w-0 items-center gap-3 rounded-[12px] font-extrabold focus-ring"
                >
                  <Avatar name={contact.name} size={36} />
                  <span className="truncate">{contact.name}</span>
                </Link>
              </td>
              <td className="truncate px-3 py-3">{contact.email}</td>
              <td className="truncate px-3 py-3">{contact.phone || <span className="text-muted-foreground">—</span>}</td>
              <td className="truncate px-3 py-3">{contact.company || <span className="text-muted-foreground">—</span>}</td>
              <td className="whitespace-nowrap px-5 py-3 text-right text-muted-foreground">{shortDate(contact.created)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function SharingLink({ waiting }: { waiting: number }) {
  const label = waiting > 0 ? `Sharing, ${waiting.toLocaleString()} waiting for you` : 'Sharing'
  const badge = waiting > 0 && (
    <span
      aria-hidden="true"
      className="pointer-events-none absolute -right-1.5 -top-1.5 flex h-[22px] min-w-[22px] items-center justify-center rounded-full bg-accent px-1.5 text-xs font-extrabold text-accent-foreground shadow-blob"
    >
      {waiting > 99 ? '99+' : waiting}
    </span>
  )
  return (
    <>
      <span className="relative inline-flex md:hidden">
        <IconLink to="/contacts/sharing" icon={Forward} label={label} />
        {badge}
      </span>
      <ButtonLink to="/contacts/sharing" variant="secondary" icon={Forward} aria-label={label} className="relative hidden md:inline-flex">
        Sharing
        {badge}
      </ButtonLink>
    </>
  )
}

function IncomingBanner({ shares }: { shares: ContactShare[] }) {
  if (shares.length === 0) return null
  const senders = new Set(shares.map((share) => share.sender))
  const contacts = shares.reduce((sum, share) => sum + share.total, 0)
  const title = senders.size > 1
    ? `${senders.size.toLocaleString()} people sent you contacts`
    : `${personName(shares[0].sender_user)} sent you ${plural(contacts, 'contact')}`
  return (
    <Link
      to={shares.length === 1 ? `/contacts/shared/${shares[0].id}` : '/contacts/sharing'}
      className="flex items-center gap-3 rounded-[22px] bg-tone-peach px-3.5 py-3 text-foreground shadow-tile transition hover:brightness-[1.02] focus-ring"
    >
      <span className="flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-[14px] bg-accent text-accent-foreground shadow-blob">
        <Inbox size={20} strokeWidth={2.2} aria-hidden="true" />
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="text-[15px] font-extrabold leading-snug">{title}</span>
        <span className="text-[13px] text-tone-peach-ink">Review them before they're added</span>
      </span>
      <span className="flex shrink-0 items-center gap-0.5 text-sm font-extrabold text-tone-peach-ink">
        Review
        <ChevronRight size={18} strokeWidth={2.4} aria-hidden="true" className="hidden md:block" />
      </span>
    </Link>
  )
}

export default function Contacts() {
  const location = useLocation()
  const [page, setPage] = usePageParam()
  const [search, setSearch] = useState('')
  const term = useDebounced(search.trim())
  const from = `/contacts${location.search}`

  const contacts = useQuery({
    queryKey: ['contacts', page, term],
    queryFn: () => listContacts({ page, search: term }),
    placeholderData: keepPreviousData,
  })
  const total = useQuery({ queryKey: ['contacts', 'count'], queryFn: () => countContacts() })
  const waiting = useQuery({
    queryKey: ['sharing', 'pending-count'],
    queryFn: countPendingShares,
    refetchInterval: SHARING_REFRESH_MS,
  })
  const waitingCount = waiting.data ?? 0
  const incoming = useQuery({
    queryKey: ['sharing', 'pending'],
    queryFn: listPendingShares,
    enabled: waitingCount > 0,
    refetchInterval: SHARING_REFRESH_MS,
  })

  const data = contacts.data
  useEffect(() => {
    if (!data || contacts.isPlaceholderData) return
    if (data.items.length === 0 && data.totalItems > 0 && page > data.totalPages) setPage(data.totalPages)
  }, [data, contacts.isPlaceholderData, page, setPage])

  const changeSearch = (next: string) => {
    setSearch(next)
    if (page > 1) setPage(1)
  }

  const changePage = (next: number) => {
    setPage(next)
    window.scrollTo({ top: 0 })
  }

  let body
  if (contacts.isPending) {
    body = <Skeleton rows={5} />
  } else if (contacts.isError && !data) {
    body = (
      <EmptyState
        icon={TriangleAlert}
        tone="rose"
        title="Couldn't load contacts"
        body={apiMessage(contacts.error, 'Check your connection and try again.')}
        action={
          <Button variant="secondary" icon={RotateCw} onClick={() => contacts.refetch()} disabled={contacts.isFetching}>
            {contacts.isFetching ? 'Retrying…' : 'Retry'}
          </Button>
        }
      />
    )
  } else if (data && data.totalItems === 0 && term) {
    body = (
      <EmptyState
        icon={SearchX}
        tone="peach"
        title="No matching contacts"
        body={`Nothing matches "${term}". Try another name, email or company.`}
        action={<Button variant="secondary" onClick={() => changeSearch('')}>Clear search</Button>}
      />
    )
  } else if (data && data.totalItems === 0) {
    body = (
      <EmptyState
        icon={Users}
        tone="peach"
        title="Add your first contact"
        body="Add people one at a time, or bring them all in from a CSV file."
        action={
          <div className="flex flex-wrap justify-center gap-2">
            <ButtonLink to="/contacts/new" icon={Plus}>Add contact</ButtonLink>
            <ButtonLink to="/contacts/import" variant="secondary" icon={Upload}>Import CSV</ButtonLink>
          </div>
        }
      />
    )
  } else if (data) {
    body = (
      <div
        aria-busy={contacts.isFetching}
        className={clsx('flex flex-col gap-4 transition-opacity md:gap-5', contacts.isPlaceholderData && 'opacity-60')}
      >
        <ul className="flex flex-col gap-2.5 lg:hidden">
          {data.items.map((contact) => (
            <li key={contact.id}>
              <ContactRow contact={contact} from={from} />
            </li>
          ))}
        </ul>
        <ContactTable contacts={data.items} from={from} />
        <Pagination page={page} pageSize={PAGE_SIZE} total={data.totalItems} onPageChange={changePage} />
      </div>
    )
  }

  return (
    <>
      <PageHeader
        title="Contacts"
        subtitle={total.data === undefined ? undefined : plural(total.data, 'contact')}
        actions={
          <>
            <SharingLink waiting={waitingCount} />
            <IconLink to="/contacts/import" icon={Upload} label="Import from CSV" className="md:hidden" />
            <ButtonLink to="/contacts/import" variant="secondary" icon={Upload} className="hidden md:inline-flex">
              Import
            </ButtonLink>
            <ButtonLink to="/contacts/new" icon={Plus}>Add</ButtonLink>
          </>
        }
      />
      <SearchField value={search} onChange={changeSearch} placeholder="Name, email or company" label="Search contacts" />
      {waitingCount > 0 && <IncomingBanner shares={incoming.data ?? []} />}
      {body}
    </>
  )
}
