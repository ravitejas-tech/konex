import { useEffect, useId, useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import { ChevronRight, Link2 } from 'lucide-react'
import { ActionBar, Button, Card, SelectField, TextField } from '../../components/ui'
import AttachmentsField from '../../components/AttachmentsField'
import EmailEditor from '../../components/EmailEditor'
import { listEmailAccounts } from '../../api/accounts'
import { attachmentRefs } from '../../api/attachments'
import { createCampaign, updateCampaign, type CampaignInput } from '../../api/campaigns'
import { htmlToText, listAllTemplates } from '../../api/templates'
import { apiMessage } from '../../lib/apiMessage'
import type { Attachment, Campaign } from '../../types'
import { ErrorState } from './campaignUi'

export interface MessageValues {
  name: string
  senderId: string
  subject: string
  body: string
  attachments: Attachment[]
}

export const DEFAULT_BATCH_SIZE = 25
export const DEFAULT_WAIT_MINUTES = 5

type Errors = Partial<Record<Exclude<keyof MessageValues, 'attachments'>, string>>

function hasBody(html: string): boolean {
  return htmlToText(html).trim() !== '' || /<img\b/i.test(html)
}

function validate(values: MessageValues, accountIds: string[]): Errors {
  const errors: Errors = {}
  if (!values.name.trim()) errors.name = 'Give the campaign a name.'
  if (!accountIds.includes(values.senderId)) errors.senderId = 'Choose the Gmail account to send from.'
  if (!values.subject.trim()) errors.subject = 'Write a subject.'
  if (!hasBody(values.body)) errors.body = 'Write a message.'
  return errors
}

interface MessageStepProps {
  values: MessageValues
  onChange: (patch: Partial<MessageValues>) => void
  draftId: string | null
  onSaved: (campaign: Campaign) => void
}

export default function MessageStep({ values, onChange, draftId, onSaved }: MessageStepProps) {
  const [errors, setErrors] = useState<Errors>({})
  const [templateId, setTemplateId] = useState('')
  const [uploading, setUploading] = useState(false)
  const messageLabel = useId()

  const accounts = useQuery({ queryKey: ['accounts'], queryFn: listEmailAccounts })
  const templates = useQuery({ queryKey: ['templates', 'all'], queryFn: listAllTemplates })

  useEffect(() => {
    if (values.senderId || !accounts.data?.length) return
    const preferred = accounts.data.find((account) => account.is_default) ?? accounts.data[0]
    onChange({ senderId: preferred.id })
  }, [accounts.data, values.senderId, onChange])

  const save = useMutation({
    mutationFn: async () => {
      const input: CampaignInput = {
        name: values.name.trim(),
        subject: values.subject.trim(),
        body_html: values.body,
        body_text: htmlToText(values.body),
        sender_account_id: values.senderId,
        attachments: attachmentRefs(values.attachments),
      }
      if (draftId) return updateCampaign(draftId, input)
      return createCampaign({ ...input, batch_size: DEFAULT_BATCH_SIZE, delay_between_batches: DEFAULT_WAIT_MINUTES * 60 })
    },
    onSuccess: onSaved,
    onError: (error) => toast.error(apiMessage(error, "Couldn't save the draft.")),
  })

  const update = (patch: Partial<MessageValues>) => {
    onChange(patch)
    const cleared = { ...errors }
    for (const key of Object.keys(patch) as Array<keyof Errors>) delete cleared[key]
    setErrors(cleared)
  }

  const next = () => {
    const found = validate(values, (accounts.data ?? []).map((account) => account.id))
    setErrors(found)
    if (Object.keys(found).length) {
      toast.error('Fill in the highlighted fields.')
      return
    }
    save.mutate()
  }

  const applyTemplate = (id: string) => {
    setTemplateId(id)
    const template = templates.data?.find((item) => item.id === id)
    if (template) update({ subject: template.subject, body: template.body_html, attachments: template.attachments ?? [] })
  }

  if (accounts.isError) {
    return <ErrorState title="Couldn't load your email accounts" error={accounts.error} onRetry={() => accounts.refetch()} retrying={accounts.isFetching} />
  }

  const accountList = accounts.data ?? []
  const selected = accountList.find((account) => account.id === values.senderId)
  const templateList = templates.data ?? []

  return (
    <>
      <Card variant="soft" className="grid grid-cols-1 items-start gap-3.5 md:grid-cols-2 md:gap-x-6 md:gap-y-4">
        <TextField
          label="Campaign name"
          value={values.name}
          onChange={(event) => update({ name: event.target.value })}
          error={errors.name}
          placeholder="January check-in"
          autoComplete="off"
        />

        {accounts.isPending ? (
          <SelectField label="Send from" value="" disabled onChange={() => undefined}>
            <option value="">Loading your Gmail accounts…</option>
          </SelectField>
        ) : accountList.length === 0 ? (
          <div className="flex flex-col gap-1.5">
            <span className="text-sm font-bold">Send from</span>
            <div className="flex flex-col gap-3 rounded-tile bg-tone-sky p-4 text-tone-sky-ink shadow-tile sm:flex-row sm:items-center">
              <p className="flex-1 text-sm font-bold leading-relaxed">Connect a Gmail account before you send a campaign.</p>
              <Link
                to="/settings/accounts"
                className="inline-flex h-11 items-center justify-center gap-2 rounded-control bg-card px-4 text-sm font-extrabold text-primary shadow-clay-sm focus-ring"
              >
                <Link2 size={18} strokeWidth={2.2} aria-hidden="true" />
                Connect Gmail
              </Link>
            </div>
            {errors.senderId && <span className="text-[13px] font-bold text-destructive">{errors.senderId}</span>}
          </div>
        ) : (
          <SelectField
            label="Send from"
            value={values.senderId}
            onChange={(event) => update({ senderId: event.target.value })}
            error={errors.senderId}
            hint={
              selected?.needs_reconnect ? (
                <span className="font-bold text-destructive">
                  This Gmail needs reconnecting. <Link to="/settings/accounts" className="underline">Open Email accounts</Link>
                </span>
              ) : undefined
            }
          >
            {!selected && <option value="">Choose an account</option>}
            {accountList.map((account) => (
              <option key={account.id} value={account.id}>
                {account.name ? `${account.name} · ${account.email}` : account.email}
              </option>
            ))}
          </SelectField>
        )}

        {templateList.length > 0 && (
          <SelectField label="Start from a template" optional value={templateId} onChange={(event) => applyTemplate(event.target.value)}>
            <option value="">No template</option>
            {templateList.map((template) => (
              <option key={template.id} value={template.id}>{template.name}</option>
            ))}
          </SelectField>
        )}

        <TextField
          label="Subject"
          value={values.subject}
          onChange={(event) => update({ subject: event.target.value })}
          error={errors.subject}
          placeholder="Quick hello for the new year, {name}"
          hint="Merge fields like {name} work here too."
          autoComplete="off"
        />

        <div className="flex flex-col gap-1.5 md:col-span-2">
          <span id={messageLabel} className="text-sm font-bold">Message</span>
          <div
            role="group"
            aria-labelledby={messageLabel}
            className="h-[440px] overflow-hidden rounded-tile md:h-[560px]"
          >
            <EmailEditor
              value={values.body}
              onChange={(body) => update({ body })}
              subject={values.subject}
              placeholder="Hi {name}, …"
            />
          </div>
          {errors.body && <span className="text-[13px] font-bold text-destructive">{errors.body}</span>}
        </div>

        <div className="md:col-span-2">
          <AttachmentsField
            value={values.attachments}
            onChange={(attachments) => onChange({ attachments })}
            onUploadingChange={setUploading}
            tone="sky"
            disabled={save.isPending}
          />
        </div>
      </Card>

      <ActionBar>
        <Button size="lg" iconRight={ChevronRight} onClick={next} disabled={save.isPending || uploading || accounts.isPending} className="flex-1 md:flex-none">
          {save.isPending ? 'Saving…' : uploading ? 'Uploading files…' : 'Next: pick contacts'}
        </Button>
      </ActionBar>
    </>
  )
}
