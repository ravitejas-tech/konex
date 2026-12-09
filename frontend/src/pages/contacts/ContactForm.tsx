import { useState, type ChangeEvent, type FormEvent } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { isAxiosError } from 'axios'
import toast from 'react-hot-toast'
import { RotateCw, Trash2, TriangleAlert, UserRound, UserX } from 'lucide-react'
import {
  ActionBar,
  Avatar,
  Button,
  ButtonLink,
  Card,
  EmptyState,
  IconButton,
  PageHeader,
  Skeleton,
  TextField,
} from '../../components/ui'
import { createContact, deleteContact, EMAIL_PATTERN, getContact, updateContact, type ContactInput } from '../../api/contacts'
import { apiMessage } from '../../lib/apiMessage'
import { confirmToast } from '../../lib/confirmToast'
import { shortDate } from '../../lib/format'
import type { Contact } from '../../types'

type FieldErrors = Partial<Record<'name' | 'email', string>>

function isNotFound(error: unknown): boolean {
  return isAxiosError(error) && error.response?.status === 404
}

function isDuplicateEmail(error: unknown): boolean {
  return (
    isAxiosError(error)
    && error.response?.status === 400
    && error.response.data?.data?.email?.code === 'validation_not_unique'
  )
}

function useBackPath(): string {
  const { state } = useLocation()
  const from = (state as { from?: unknown } | null)?.from
  return typeof from === 'string' && from.startsWith('/contacts') ? from : '/contacts'
}

function ContactEditor({ contact, back }: { contact?: Contact; back: string }) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [values, setValues] = useState<ContactInput>({
    name: contact?.name ?? '',
    email: contact?.email ?? '',
    phone: contact?.phone ?? '',
    company: contact?.company ?? '',
  })
  const [errors, setErrors] = useState<FieldErrors>({})

  const save = useMutation({
    mutationFn: (input: ContactInput) => (contact ? updateContact(contact.id, input) : createContact(input)),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['contacts'] })
      void queryClient.invalidateQueries({ queryKey: ['overview'] })
      toast.success('Contact saved')
      navigate(back)
    },
    onError: (error) => {
      if (isDuplicateEmail(error)) {
        setErrors((current) => ({ ...current, email: 'Another contact already uses this email' }))
        document.getElementById('contact-email')?.focus()
      } else {
        toast.error(apiMessage(error, "Couldn't save this contact"))
      }
    },
  })

  const remove = useMutation({
    mutationFn: (id: string) => deleteContact(id),
    onSuccess: (_, id) => {
      queryClient.removeQueries({ queryKey: ['contacts', 'detail', id] })
      void queryClient.invalidateQueries({ queryKey: ['contacts'], refetchType: 'none' })
      void queryClient.invalidateQueries({ queryKey: ['overview'] })
      toast.success('Contact deleted')
      navigate(back)
    },
    onError: (error) => toast.error(apiMessage(error, "Couldn't delete this contact")),
  })

  const busy = save.isPending || remove.isPending

  const change = (field: keyof ContactInput) => (event: ChangeEvent<HTMLInputElement>) => {
    const next = event.target.value
    setValues((current) => ({ ...current, [field]: next }))
    if (field === 'name' || field === 'email') setErrors((current) => ({ ...current, [field]: undefined }))
  }

  const submit = (event: FormEvent) => {
    event.preventDefault()
    const email = values.email.trim()
    const next: FieldErrors = {}
    if (!values.name.trim()) next.name = 'Enter a name'
    if (!email) next.email = 'Enter an email address'
    else if (!EMAIL_PATTERN.test(email)) next.email = 'Enter a valid email, like maya@example.com'
    setErrors(next)
    if (next.name || next.email) {
      document.getElementById(next.name ? 'contact-name' : 'contact-email')?.focus()
      return
    }
    save.mutate(values)
  }

  const confirmDelete = () => {
    if (!contact) return
    confirmToast({
      message: `Delete ${contact.name}? They'll be removed from future campaigns.`,
      confirmText: 'Delete',
      onConfirm: () => remove.mutate(contact.id),
    })
  }

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-4 md:gap-6">
      <PageHeader
        title={contact ? 'Edit contact' : 'Add contact'}
        subtitle={contact ? `Added ${shortDate(contact.created)}` : undefined}
        back={contact ? back : undefined}
        close={contact ? undefined : back}
        actions={
          contact && (
            <IconButton icon={Trash2} label="Delete contact" variant="danger" onClick={confirmDelete} disabled={busy} />
          )
        }
      />

      <div aria-hidden="true" className="flex justify-center py-1.5 md:hidden">
        {contact ? (
          <Avatar name={contact.name} size={84} />
        ) : (
          <span className="flex h-[84px] w-[84px] items-center justify-center rounded-[28px] bg-tone-peach text-foreground shadow-blob">
            <UserRound size={40} strokeWidth={2.2} />
          </span>
        )}
      </div>

      <form noValidate onSubmit={submit} className="flex flex-col gap-4">
        <Card variant="soft" className="grid grid-cols-1 gap-4 md:grid-cols-2 md:gap-x-6">
          <TextField
            id="contact-name"
            label="Name"
            value={values.name}
            onChange={change('name')}
            error={errors.name}
            autoComplete="off"
            maxLength={200}
          />
          <TextField
            id="contact-email"
            label="Email"
            type="email"
            inputMode="email"
            value={values.email}
            onChange={change('email')}
            error={errors.email}
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
          />
          <TextField
            label="Phone"
            optional
            type="tel"
            inputMode="tel"
            value={values.phone}
            onChange={change('phone')}
            placeholder="+91 98765 43210"
            autoComplete="off"
          />
          <TextField
            label="Company"
            optional
            value={values.company}
            onChange={change('company')}
            autoComplete="off"
          />
        </Card>

        <p className="text-center text-[13px] leading-relaxed text-muted-foreground">
          Each email can only be saved once. Name and company fill in{' '}
          <strong className="font-extrabold text-foreground">{'{name}'}</strong> and{' '}
          <strong className="font-extrabold text-foreground">{'{company}'}</strong> in your emails.
        </p>

        <ActionBar>
          <Button type="submit" size="lg" disabled={busy} className="w-full md:w-auto">
            {save.isPending ? 'Saving…' : 'Save contact'}
          </Button>
        </ActionBar>
      </form>
    </div>
  )
}

export default function ContactForm() {
  const { id } = useParams()
  const back = useBackPath()
  const contact = useQuery({
    queryKey: ['contacts', 'detail', id],
    queryFn: () => getContact(id ?? ''),
    enabled: !!id,
    retry: (failures, error) => !isNotFound(error) && failures < 1,
  })

  if (!id) return <ContactEditor back={back} />
  if (contact.data) return <ContactEditor key={contact.data.id} contact={contact.data} back={back} />

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-4 md:gap-6">
      <PageHeader title="Edit contact" back={back} />
      {contact.isError ? (
        isNotFound(contact.error) ? (
          <EmptyState
            icon={UserX}
            tone="rose"
            title="Contact not found"
            body="It may have been deleted, or the link is wrong."
            action={<ButtonLink to="/contacts" variant="secondary">Back to contacts</ButtonLink>}
          />
        ) : (
          <EmptyState
            icon={TriangleAlert}
            tone="rose"
            title="Couldn't load this contact"
            body={apiMessage(contact.error, 'Check your connection and try again.')}
            action={
              <Button variant="secondary" icon={RotateCw} onClick={() => contact.refetch()} disabled={contact.isFetching}>
                {contact.isFetching ? 'Retrying…' : 'Retry'}
              </Button>
            }
          />
        )
      ) : (
        <Skeleton rows={4} height={76} />
      )}
    </div>
  )
}
