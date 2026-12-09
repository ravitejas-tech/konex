import { useEffect, useId, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import { ChevronRight, Forward, RotateCw, UserPlus, Users } from 'lucide-react'
import clsx from 'clsx'
import {
  ActionBar, Avatar, Button, ButtonLink, Card, CheckRow, EmptyState, PageHeader, Pagination, SearchField, Sheet, Skeleton,
  Stepper, TextArea,
} from '../../components/ui'
import { listContactIds, listContacts } from '../../api/contacts'
import { listShareRecipients, shareContacts } from '../../api/sharing'
import { apiMessage } from '../../lib/apiMessage'
import { plural } from '../../lib/format'
import { PAGE_SIZE, usePageParam } from '../../lib/paging'
import { useDebounced } from '../../lib/useDebounced'
import type { Person } from '../../types'
import { ErrorState } from '../campaigns/campaignUi'
import { firstName } from './sharingUi'

const MAX_SHARE = 10_000
const NOTE_LIMIT = 1000

export default function ShareContacts() {
  const [, setParams] = useSearchParams()
  const [page, setPage] = usePageParam()
  const [search, setSearch] = useState('')
  const term = useDebounced(search.trim(), 300)
  const lastTerm = useRef(term)
  const [selected, setSelected] = useState<Set<string>>(() => new Set())
  const [sending, setSending] = useState(false)

  useEffect(() => {
    if (term === lastTerm.current) return
    lastTerm.current = term
    setParams(
      (current) => {
        const next = new URLSearchParams(current)
        next.delete('page')
        return next
      },
      { replace: true },
    )
  }, [term, setParams])

  const contacts = useQuery({
    queryKey: ['contacts', 'picker', term, page],
    queryFn: () => listContacts({ page, search: term }),
    placeholderData: keepPreviousData,
  })
  const matchingIds = useQuery({
    queryKey: ['contacts', 'ids', term],
    queryFn: () => listContactIds(term),
  })

  const ids = matchingIds.data ?? []
  const allPicked = ids.length > 0 && ids.every((id) => selected.has(id))
  const count = selected.size

  const toggle = (id: string, checked: boolean) => {
    setSelected((current) => {
      const next = new Set(current)
      if (checked) next.add(id)
      else next.delete(id)
      return next
    })
  }

  const toggleAll = (checked: boolean) => {
    setSelected((current) => {
      const next = new Set(current)
      for (const id of ids) {
        if (checked) next.add(id)
        else next.delete(id)
      }
      return next
    })
  }

  let body
  if (contacts.isPending) {
    body = <Skeleton rows={6} height={60} />
  } else if (contacts.isError && !contacts.data) {
    body = <ErrorState title="Couldn't load contacts" error={contacts.error} onRetry={() => contacts.refetch()} retrying={contacts.isFetching} />
  } else if (contacts.data.totalItems === 0 && !term && !search.trim()) {
    body = (
      <EmptyState
        icon={Users}
        tone="peach"
        title="No contacts to share"
        body="Add some contacts first, then send them to someone on your team."
        action={<ButtonLink to="/contacts/new" icon={UserPlus}>Add contact</ButtonLink>}
      />
    )
  } else {
    const total = contacts.data.totalItems
    body = (
      <>
        <SearchField value={search} onChange={setSearch} placeholder="Name, email or company" label="Search contacts" />

        <Card padded={false} className="flex flex-col px-4 py-0.5">
          <div className="border-b-[3px] border-muted">
            <CheckRow
              checked={allPicked}
              onChange={toggleAll}
              disabled={!matchingIds.data || ids.length === 0}
              title={term ? `Select all ${total.toLocaleString()} matches` : `Select all ${total.toLocaleString()}`}
              subtitle={term ? 'Every match, on all pages' : 'Every contact, on all pages'}
              aside={
                <span className="shrink-0 rounded-full bg-primary px-3 py-1.5 text-xs font-extrabold text-primary-foreground shadow-btn">
                  {count.toLocaleString()} picked
                </span>
              }
            />
          </div>
          {contacts.data.items.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">No contacts match "{term || search.trim()}".</p>
          ) : (
            <ul className={clsx('flex flex-col divide-y-2 divide-muted transition-opacity', contacts.isPlaceholderData && 'opacity-60')}>
              {contacts.data.items.map((contact) => (
                <li key={contact.id}>
                  <CheckRow
                    checked={selected.has(contact.id)}
                    onChange={(checked) => toggle(contact.id, checked)}
                    title={contact.name || contact.email}
                    subtitle={[contact.company, contact.email].filter(Boolean).join(' · ')}
                  />
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Pagination page={page} pageSize={PAGE_SIZE} total={total} onPageChange={setPage} />

        <ActionBar>
          <Button
            size="lg"
            iconRight={count > 0 && count <= MAX_SHARE ? ChevronRight : undefined}
            onClick={() => setSending(true)}
            disabled={count === 0 || count > MAX_SHARE}
            className="flex-1 md:flex-none"
          >
            {count === 0
              ? 'Pick at least one contact'
              : count > MAX_SHARE
                ? `Pick up to ${MAX_SHARE.toLocaleString()} contacts`
                : `Next · ${plural(count, 'contact')}`}
          </Button>
        </ActionBar>
      </>
    )
  }

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-4 md:gap-6">
      <PageHeader
        title="Share contacts"
        subtitle={sending ? 'Step 2 of 2 · Send' : 'Step 1 of 2 · Pick contacts'}
        close="/contacts/sharing"
      />
      <Stepper steps={['Contacts', 'Send']} current={sending ? 1 : 0} />
      {body}
      {sending && <SendSheet leadIds={[...selected]} onClose={() => setSending(false)} />}
    </div>
  )
}

function SendSheet({ leadIds, onClose }: { leadIds: string[]; onClose: () => void }) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const radioName = useId()
  const [to, setTo] = useState<string | null>(null)
  const [note, setNote] = useState('')
  const count = leadIds.length

  const people = useQuery({ queryKey: ['sharing', 'recipients'], queryFn: listShareRecipients })
  const list = people.data ?? []
  const picked = list.find((person) => person.id === to) ?? (list.length === 1 ? list[0] : undefined)
  const pickedName = picked ? picked.name || picked.email : ''

  const send = useMutation({
    mutationFn: (person: Person) => shareContacts(person.id, leadIds, note),
    onSuccess: (_, person) => {
      toast.success(`Sent ${plural(count, 'contact')} to ${person.name || person.email}`)
      void queryClient.invalidateQueries({ queryKey: ['sharing'] })
      navigate('/contacts/sharing?tab=sent', { replace: true })
    },
    onError: (error) => toast.error(apiMessage(error, "Couldn't send the contacts.")),
  })

  const close = () => {
    if (!send.isPending) onClose()
  }

  const title = `Send ${plural(count, 'contact')}`

  if (people.isPending) {
    return (
      <Sheet open onClose={close} title={title}>
        <Skeleton rows={3} height={60} />
      </Sheet>
    )
  }

  if (people.isError) {
    return (
      <Sheet
        open
        onClose={close}
        title={title}
        footer={<Button variant="secondary" size="lg" block onClick={close}>Cancel</Button>}
      >
        <div className="flex flex-col items-start gap-3 rounded-tile bg-tone-rose p-4 text-sm font-bold text-tone-rose-ink shadow-tile">
          {apiMessage(people.error, "Couldn't load the people you can send to.")}
          <Button variant="secondary" size="sm" icon={RotateCw} onClick={() => people.refetch()} disabled={people.isFetching}>
            {people.isFetching ? 'Retrying…' : 'Retry'}
          </Button>
        </div>
      </Sheet>
    )
  }

  if (list.length === 0) {
    return (
      <Sheet
        open
        onClose={close}
        title={title}
        footer={<Button variant="secondary" size="lg" block onClick={close}>Cancel</Button>}
      >
        <EmptyState
          icon={Users}
          tone="mint"
          title="No one to send to yet"
          body="Only active people can receive contacts. Add someone in Settings › People."
          action={<ButtonLink to="/settings/people" variant="secondary">Open People</ButtonLink>}
        />
      </Sheet>
    )
  }

  const who = picked ? firstName(pickedName) : 'They'

  return (
    <Sheet
      open
      onClose={close}
      title={title}
      footer={
        <>
          <Button variant="secondary" size="lg" onClick={close} disabled={send.isPending}>Cancel</Button>
          <Button
            size="lg"
            icon={picked ? Forward : undefined}
            className="flex-1"
            disabled={!picked || send.isPending}
            onClick={() => picked && send.mutate(picked)}
          >
            {send.isPending ? 'Sending…' : picked ? `Send to ${firstName(pickedName)}` : 'Choose who gets them'}
          </Button>
        </>
      }
    >
      <fieldset>
        <legend className="pb-2 text-sm font-bold">To</legend>
        <ul className="flex max-h-[40vh] flex-col divide-y-2 divide-muted overflow-y-auto rounded-tile bg-card px-3.5 shadow-clay-sm">
          {list.map((person) => {
            const name = person.name || person.email
            const checked = picked?.id === person.id
            return (
              <li key={person.id}>
                <label className="flex cursor-pointer items-center gap-3 py-2.5">
                  <input
                    type="radio"
                    name={radioName}
                    value={person.id}
                    checked={checked}
                    onChange={() => setTo(person.id)}
                    className="peer sr-only"
                  />
                  <Avatar name={name} size={40} />
                  <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className="truncate text-[15px] font-extrabold">{name}</span>
                    <span className="truncate text-[13px] text-muted-foreground">{person.email}</span>
                  </span>
                  <span
                    aria-hidden="true"
                    className={clsx(
                      'flex h-[26px] w-[26px] shrink-0 items-center justify-center rounded-full transition peer-focus-visible:ring-4 peer-focus-visible:ring-primary/30',
                      checked ? 'bg-primary shadow-btn' : 'bg-muted shadow-well',
                    )}
                  >
                    {checked && <span className="h-2.5 w-2.5 rounded-full bg-primary-foreground" />}
                  </span>
                </label>
              </li>
            )
          })}
        </ul>
      </fieldset>
      <TextArea
        label="Note"
        optional
        rows={3}
        maxLength={NOTE_LIMIT}
        value={note}
        onChange={(event) => setNote(event.target.value)}
        hint={note.length > NOTE_LIMIT - 100 ? `${(NOTE_LIMIT - note.length).toLocaleString()} characters left` : undefined}
      />
      <p className="text-[13px] leading-relaxed text-muted-foreground">
        {who} {picked ? 'gets' : 'get'} their own copy after accepting.{' '}
        {count === 1 ? 'Your contact stays as it is.' : `Your ${plural(count, 'contact')} stay as they are.`}
      </p>
    </Sheet>
  )
}
