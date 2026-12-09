import { useEffect, useId, useMemo, useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import { AlertCircle, Plus, RefreshCw, Shuffle, Trash2, UserCheck, UserX, Users } from 'lucide-react'
import { EMAIL_PATTERN } from '../../api/contacts'
import { addPerson, listPeople, removePerson, updatePerson } from '../../api/people'
import { Avatar, Button, Card, EmptyState, PageHeader, Pagination, PasswordField, Sheet, Skeleton, StatusPill, TextField } from '../../components/ui'
import { apiMessage } from '../../lib/apiMessage'
import { confirmToast } from '../../lib/confirmToast'
import { PAGE_SIZE, usePageParam } from '../../lib/paging'
import { useAuthStore } from '../../store/auth'
import type { Person } from '../../types'

type PersonField = 'name' | 'email' | 'password'
type FieldErrors = Partial<Record<PersonField, string>>

const PASSWORD_CHARS = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789'

function generatePassword(length = 14): string {
  const values = crypto.getRandomValues(new Uint32Array(length))
  return Array.from(values, (value) => PASSWORD_CHARS[value % PASSWORD_CHARS.length]).join('')
}

function fieldMessage(field: PersonField, code: string | undefined, fallback: string | undefined): string {
  if (code === 'validation_required') return field === 'password' ? 'Enter a password' : `Enter their ${field}`
  if (code === 'validation_not_unique' && field === 'email') return 'Someone here already uses this email'
  if (code === 'validation_is_email') return "That doesn't look like an email"
  if (code === 'validation_length_out_of_range') return field === 'password' ? 'Use 8 to 71 characters' : 'Keep it under 255 characters'
  return fallback || 'Check this field'
}

function serverFieldErrors(error: unknown): FieldErrors {
  const data = (error as { response?: { data?: { data?: unknown } } } | null)?.response?.data?.data
  if (!data || typeof data !== 'object') return {}
  const out: FieldErrors = {}
  for (const field of ['name', 'email', 'password'] as const) {
    const entry = (data as Record<string, unknown>)[field]
    if (!entry || typeof entry !== 'object') continue
    const { code, message } = entry as { code?: string; message?: string }
    out[field] = fieldMessage(field, code, message)
  }
  return out
}

export default function People() {
  const qc = useQueryClient()
  const me = useAuthStore((state) => state.user)
  const [page, setPage] = usePageParam()
  const [adding, setAdding] = useState(false)

  const peopleQuery = useQuery({ queryKey: ['people'], queryFn: listPeople })
  const people = useMemo(() => {
    const list = peopleQuery.data ?? []
    return [...list.filter((person) => person.id === me?.id), ...list.filter((person) => person.id !== me?.id)]
  }, [peopleQuery.data, me?.id])

  const pages = Math.max(1, Math.ceil(people.length / PAGE_SIZE))
  const current = Math.min(page, pages)
  const visible = people.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE)

  useEffect(() => {
    if (peopleQuery.isSuccess && page > pages) setPage(pages)
  }, [peopleQuery.isSuccess, page, pages, setPage])

  const activeMutation = useMutation({
    mutationFn: (person: Person) => updatePerson(person.id, { is_active: !person.is_active }),
    onSuccess: (_, person) => {
      toast.success(person.is_active ? `${person.name || person.email} deactivated` : `${person.name || person.email} activated`)
      void qc.invalidateQueries({ queryKey: ['people'] })
    },
    onError: (error) => toast.error(apiMessage(error, "Couldn't update this person")),
  })

  const removeMutation = useMutation({
    mutationFn: (person: Person) => removePerson(person.id),
    onSuccess: (_, person) => {
      toast.success(`${person.name || person.email} removed`)
      void qc.invalidateQueries({ queryKey: ['people'] })
    },
    onError: (error) => toast.error(apiMessage(error, "Couldn't remove this person")),
  })

  const remove = (person: Person) => {
    confirmToast({
      message: `Remove ${person.name || person.email}? Only people with no contacts, templates or campaigns of their own can be removed. Deactivate anyone else instead.`,
      confirmText: 'Remove',
      onConfirm: () => removeMutation.mutate(person),
    })
  }

  return (
    <>
      <PageHeader
        title="People"
        subtitle="Same access for everyone"
        back="/settings"
        actions={
          <Button icon={Plus} onClick={() => setAdding(true)}>
            <span className="md:hidden">Add</span>
            <span className="hidden md:inline">Add person</span>
          </Button>
        }
      />

      {peopleQuery.isLoading ? (
        <Skeleton rows={4} height={72} />
      ) : peopleQuery.isError ? (
        <EmptyState
          icon={AlertCircle}
          tone="rose"
          title="Couldn't load people"
          body={apiMessage(peopleQuery.error, 'Check your connection and try again.')}
          action={<Button icon={RefreshCw} onClick={() => peopleQuery.refetch()}>Retry</Button>}
        />
      ) : people.length === 0 ? (
        <EmptyState
          icon={Users}
          tone="peach"
          title="No one here yet"
          body="Add the people who should be able to sign in to Konex."
          action={<Button icon={Plus} onClick={() => setAdding(true)}>Add person</Button>}
        />
      ) : (
        <>
          <ul className="flex flex-col gap-3">
            {visible.map((person) => {
              const isMe = person.id === me?.id
              const toggling = activeMutation.isPending && activeMutation.variables?.id === person.id
              const removing = removeMutation.isPending && removeMutation.variables?.id === person.id
              return (
                <li key={person.id}>
                  <Card variant="row" className="flex flex-col gap-3 md:flex-row md:items-center">
                    <div className="flex min-w-0 flex-1 items-center gap-3">
                      <Avatar name={person.name || person.email} />
                      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                        <span className="flex min-w-0 items-center gap-2">
                          <span className="truncate text-[15px] font-extrabold">{person.name || person.email}</span>
                          {isMe && <StatusPill tone="mint">You</StatusPill>}
                          {!person.is_active && <StatusPill tone="muted">Inactive</StatusPill>}
                        </span>
                        <span className="truncate text-[13px] text-muted-foreground">{person.email}</span>
                      </div>
                    </div>
                    {!isMe && (
                      <div className="flex justify-end gap-2">
                        <Button
                          variant="secondary"
                          size="sm"
                          icon={person.is_active ? UserX : UserCheck}
                          disabled={toggling}
                          onClick={() => activeMutation.mutate(person)}
                        >
                          {toggling ? 'Saving…' : person.is_active ? 'Deactivate' : 'Activate'}
                        </Button>
                        <Button variant="danger" size="sm" icon={Trash2} disabled={removing} onClick={() => remove(person)}>
                          {removing ? 'Removing…' : 'Remove'}
                        </Button>
                      </div>
                    )}
                  </Card>
                </li>
              )
            })}
          </ul>
          {people.length > PAGE_SIZE && (
            <Pagination page={current} pageSize={PAGE_SIZE} total={people.length} onPageChange={setPage} />
          )}
        </>
      )}

      {adding && (
        <AddPersonSheet
          onClose={() => setAdding(false)}
          onAdded={() => {
            setAdding(false)
            void qc.invalidateQueries({ queryKey: ['people'] })
          }}
        />
      )}
    </>
  )
}

function AddPersonSheet({ onClose, onAdded }: { onClose: () => void; onAdded: () => void }) {
  const formId = useId()
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [errors, setErrors] = useState<FieldErrors>({})

  const mutation = useMutation({
    mutationFn: addPerson,
    onSuccess: (person) => {
      toast.success(`${person.name || name.trim()} added`)
      onAdded()
    },
    onError: (error) => {
      const fields = serverFieldErrors(error)
      if (Object.keys(fields).length) setErrors(fields)
      else toast.error(apiMessage(error, "Couldn't add this person"))
    },
  })

  const submit = (event: FormEvent) => {
    event.preventDefault()
    const next: FieldErrors = {}
    if (!name.trim()) next.name = 'Enter their name'
    if (!email.trim()) next.email = 'Enter their email'
    else if (!EMAIL_PATTERN.test(email.trim())) next.email = "That doesn't look like an email"
    if (password.length < 8) next.password = 'Use at least 8 characters'
    else if (password.length > 71) next.password = 'Use 71 characters or fewer'
    setErrors(next)
    if (Object.keys(next).length) return
    mutation.mutate({ name: name.trim(), email: email.trim(), password })
  }

  const generate = () => {
    setPassword(generatePassword())
    setShowPassword(true)
    setErrors((current) => ({ ...current, password: undefined }))
  }

  return (
    <Sheet
      open
      onClose={onClose}
      title="Add a person"
      footer={
        <>
          <Button variant="secondary" size="lg" onClick={onClose}>Cancel</Button>
          <Button type="submit" form={formId} size="lg" className="flex-1" disabled={mutation.isPending}>
            {mutation.isPending ? 'Adding…' : 'Add person'}
          </Button>
        </>
      }
    >
      <form id={formId} noValidate onSubmit={submit} className="flex flex-col gap-3.5">
        <TextField
          label="Name"
          autoComplete="off"
          value={name}
          error={errors.name}
          onChange={(event) => setName(event.target.value)}
        />
        <TextField
          label="Email"
          type="email"
          inputMode="email"
          autoComplete="off"
          value={email}
          error={errors.email}
          onChange={(event) => setEmail(event.target.value)}
        />
        <PasswordField
          label="Temporary password"
          autoComplete="new-password"
          value={password}
          error={errors.password}
          visible={showPassword}
          onVisibleChange={setShowPassword}
          onChange={(event) => setPassword(event.target.value)}
          hint="Share it with them privately. They can change it in Settings after signing in."
          action={
            <Button variant="ghost" size="sm" icon={Shuffle} onClick={generate} className="-my-2">
              Generate
            </Button>
          }
        />
      </form>
    </Sheet>
  )
}
