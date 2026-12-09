import { useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { keepPreviousData, useMutation, useQuery } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import { Upload, UserPlus, Users } from 'lucide-react'
import {
  ActionBar, Button, ButtonLink, Card, CheckRow, EmptyState, Pagination, SearchField, Skeleton,
} from '../../components/ui'
import { listContactIds, listContacts } from '../../api/contacts'
import { setRecipients } from '../../api/campaigns'
import { apiMessage } from '../../lib/apiMessage'
import { plural } from '../../lib/format'
import { PAGE_SIZE, usePageParam } from '../../lib/paging'
import { useDebounced } from '../../lib/useDebounced'
import { ErrorState } from './campaignUi'

interface ContactsStepProps {
  draftId: string
  selected: Set<string>
  onSelectedChange: (next: Set<string>) => void
  ready: boolean
  backTo: string
  onDone: (total: number) => void
}

export default function ContactsStep({ draftId, selected, onSelectedChange, ready, backTo, onDone }: ContactsStepProps) {
  const [, setParams] = useSearchParams()
  const [page, setPage] = usePageParam()
  const [search, setSearch] = useState('')
  const term = useDebounced(search.trim(), 300)
  const lastTerm = useRef(term)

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

  const save = useMutation({
    mutationFn: () => setRecipients(draftId, [...selected]),
    onSuccess: onDone,
    onError: (error) => toast.error(apiMessage(error, "Couldn't save the contacts.")),
  })

  const ids = matchingIds.data ?? []
  const allPicked = ids.length > 0 && ids.every((id) => selected.has(id))

  const toggle = (id: string, checked: boolean) => {
    const next = new Set(selected)
    if (checked) next.add(id)
    else next.delete(id)
    onSelectedChange(next)
  }

  const toggleAll = (checked: boolean) => {
    const next = new Set(selected)
    for (const id of ids) {
      if (checked) next.add(id)
      else next.delete(id)
    }
    onSelectedChange(next)
  }

  if (!ready || contacts.isPending) return <Skeleton rows={6} height={60} />
  if (contacts.isError) {
    return <ErrorState title="Couldn't load contacts" error={contacts.error} onRetry={() => contacts.refetch()} retrying={contacts.isFetching} />
  }

  const total = contacts.data.totalItems
  if (total === 0 && !term && !search.trim()) {
    return (
      <>
        <EmptyState
          icon={Users}
          tone="peach"
          title="No contacts yet"
          body="Add the people you want to email, one by one or from a CSV file."
          action={
            <div className="flex flex-wrap justify-center gap-2">
              <ButtonLink to="/contacts/new" icon={UserPlus}>Add contact</ButtonLink>
              <ButtonLink to="/contacts/import" icon={Upload} variant="secondary">Import a CSV</ButtonLink>
            </div>
          }
        />
        <ActionBar>
          <ButtonLink to={backTo} variant="secondary" size="lg">Back</ButtonLink>
        </ActionBar>
      </>
    )
  }

  const count = selected.size

  return (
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
          <ul className="flex flex-col divide-y-2 divide-muted">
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
        <ButtonLink to={backTo} variant="secondary" size="lg">Back</ButtonLink>
        <Button size="lg" onClick={() => save.mutate()} disabled={count === 0 || save.isPending} className="flex-1 md:flex-none">
          {save.isPending ? 'Saving…' : count === 0 ? 'Pick at least one contact' : `Review · ${plural(count, 'contact')}`}
        </Button>
      </ActionBar>
    </>
  )
}
