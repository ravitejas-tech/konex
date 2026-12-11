import { useState, type FormEvent } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { isAxiosError } from 'axios'
import toast from 'react-hot-toast'
import { FileX, RotateCw, Trash2, TriangleAlert } from 'lucide-react'
import {
  ActionBar,
  Button,
  ButtonLink,
  Card,
  EmptyState,
  IconButton,
  PageHeader,
  Skeleton,
  TextField,
} from '../../components/ui'
import AttachmentsField from '../../components/AttachmentsField'
import EmailEditor from '../../components/EmailEditor'
import { createTemplate, deleteTemplate, getTemplate, htmlToText, updateTemplate, type TemplateInput } from '../../api/templates'
import { apiMessage } from '../../lib/apiMessage'
import { confirmToast } from '../../lib/confirmToast'
import { useAuthStore } from '../../store/auth'
import type { Attachment, Template } from '../../types'

type FieldErrors = Partial<Record<'name' | 'subject' | 'body', string>>

function isNotFound(error: unknown): boolean {
  return isAxiosError(error) && error.response?.status === 404
}

function useBackPath(): string {
  const { state } = useLocation()
  const from = (state as { from?: unknown } | null)?.from
  return typeof from === 'string' && from.startsWith('/templates') ? from : '/templates'
}

function TemplateForm({ template, back }: { template?: Template; back: string }) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const username = useAuthStore((state) => state.user?.username ?? '')
  const [name, setName] = useState(template?.name ?? '')
  const [subject, setSubject] = useState(template?.subject ?? '')
  const [body, setBody] = useState(template?.body_html ?? '')
  const [attachments, setAttachments] = useState<Attachment[]>(template?.attachments ?? [])
  const [uploading, setUploading] = useState(false)
  const [errors, setErrors] = useState<FieldErrors>({})

  const save = useMutation({
    mutationFn: (input: TemplateInput) => (template ? updateTemplate(template.id, input) : createTemplate(input, username)),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['templates'] })
      toast.success('Template saved')
      navigate(back)
    },
    onError: (error) => toast.error(apiMessage(error, "Couldn't save this template")),
  })

  const remove = useMutation({
    mutationFn: (id: string) => deleteTemplate(id),
    onSuccess: (_, id) => {
      queryClient.removeQueries({ queryKey: ['templates', 'detail', id] })
      void queryClient.invalidateQueries({ queryKey: ['templates'], refetchType: 'none' })
      toast.success('Template deleted')
      navigate(back)
    },
    onError: (error) => toast.error(apiMessage(error, "Couldn't delete this template")),
  })

  const busy = save.isPending || remove.isPending

  const submit = (event: FormEvent) => {
    event.preventDefault()
    const text = htmlToText(body)
    const next: FieldErrors = {}
    if (!name.trim()) next.name = 'Give the template a name'
    if (!subject.trim()) next.subject = 'Enter a subject'
    if (!text) next.body = 'Write a message'
    setErrors(next)
    if (next.name || next.subject) {
      document.getElementById(next.name ? 'template-name' : 'template-subject')?.focus()
      return
    }
    if (next.body) return
    save.mutate({ name: name.trim(), subject: subject.trim(), body_html: body, body_text: text, attachments })
  }

  const confirmDelete = () => {
    if (!template) return
    confirmToast({
      message: `Delete "${template.name}"? Campaigns that already used it keep their copy.`,
      confirmText: 'Delete',
      onConfirm: () => remove.mutate(template.id),
    })
  }

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-4 md:gap-6">
      <PageHeader
        title={template ? 'Edit template' : 'New template'}
        back={template ? back : undefined}
        close={template ? undefined : back}
        actions={
          template && (
            <IconButton icon={Trash2} label="Delete template" variant="danger" onClick={confirmDelete} disabled={busy} />
          )
        }
      />

      <form noValidate onSubmit={submit} className="flex flex-col gap-4">
        <Card variant="soft" className="flex flex-col gap-4">
          <div className="grid grid-cols-1 items-start gap-4 md:grid-cols-2">
            <TextField
              id="template-name"
              label="Template name"
              value={name}
              onChange={(event) => {
                setName(event.target.value)
                setErrors((current) => ({ ...current, name: undefined }))
              }}
              error={errors.name}
              placeholder="Friendly check-in"
              autoComplete="off"
              maxLength={200}
            />
            <TextField
              id="template-subject"
              label="Subject"
              value={subject}
              onChange={(event) => {
                setSubject(event.target.value)
                setErrors((current) => ({ ...current, subject: undefined }))
              }}
              error={errors.subject}
              hint="Merge fields like {name} work here too."
              placeholder="Quick hello, {name}"
              autoComplete="off"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <span className="text-sm font-bold">Message</span>
            <div className="h-[500px] md:h-[560px]">
              <EmailEditor
                value={body}
                onChange={(html) => {
                  setBody(html)
                  setErrors((current) => (current.body ? { ...current, body: undefined } : current))
                }}
                subject={subject}
                placeholder="Hi {name}, …"
              />
            </div>
            {errors.body && <span role="alert" className="text-[13px] font-bold text-destructive">{errors.body}</span>}
          </div>

          <AttachmentsField
            value={attachments}
            onChange={setAttachments}
            onUploadingChange={setUploading}
            tone="butter"
            disabled={busy}
          />
        </Card>

        <ActionBar>
          <Button type="submit" size="lg" disabled={busy || uploading} className="w-full md:w-auto">
            {save.isPending ? 'Saving…' : uploading ? 'Uploading files…' : 'Save template'}
          </Button>
        </ActionBar>
      </form>
    </div>
  )
}

export default function TemplateEditor() {
  const { id } = useParams()
  const back = useBackPath()
  const template = useQuery({
    queryKey: ['templates', 'detail', id],
    queryFn: () => getTemplate(id ?? ''),
    enabled: !!id,
    retry: (failures, error) => !isNotFound(error) && failures < 1,
  })

  if (!id) return <TemplateForm back={back} />
  if (template.data) return <TemplateForm key={template.data.id} template={template.data} back={back} />

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-4 md:gap-6">
      <PageHeader title="Edit template" back={back} />
      {template.isError ? (
        isNotFound(template.error) ? (
          <EmptyState
            icon={FileX}
            tone="rose"
            title="Template not found"
            body="It may have been deleted, or the link is wrong."
            action={<ButtonLink to="/templates" variant="secondary">Back to templates</ButtonLink>}
          />
        ) : (
          <EmptyState
            icon={TriangleAlert}
            tone="rose"
            title="Couldn't load this template"
            body={apiMessage(template.error, 'Check your connection and try again.')}
            action={
              <Button variant="secondary" icon={RotateCw} onClick={() => template.refetch()} disabled={template.isFetching}>
                {template.isFetching ? 'Retrying…' : 'Retry'}
              </Button>
            }
          />
        )
      ) : (
        <>
          <Skeleton rows={2} height={76} />
          <Skeleton rows={1} height={360} />
        </>
      )}
    </div>
  )
}
