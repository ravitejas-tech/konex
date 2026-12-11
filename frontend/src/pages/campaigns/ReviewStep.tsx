import { useMemo, useRef, useState, type SyntheticEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import { MailCheck, Paperclip, Send, Users } from 'lucide-react'
import { ActionBar, Button, ButtonLink, Card, EmptyState, Skeleton, TextField } from '../../components/ui'
import { listEmailAccounts } from '../../api/accounts'
import { attachmentsSize, formatBytes } from '../../api/attachments'
import { getContact } from '../../api/contacts'
import {
  estimateSend, listRecipients, sendCampaign, sendTestEmail, updateCampaign, type CampaignDetail,
} from '../../api/campaigns'
import { personalise } from '../../api/templates'
import { apiMessage } from '../../lib/apiMessage'
import { plural } from '../../lib/format'
import { aboutDuration, escapeHtml } from './campaignUi'
import type { MessageValues } from './MessageStep'

interface ReviewStepProps {
  draft: CampaignDetail
  values: MessageValues
  recipients: number
  contactsPath: string
}

interface PreviewContact {
  name: string
  email: string
  company: string
  phone: string
}

function minutesText(seconds: number): string {
  return String(Number((seconds / 60).toFixed(2)))
}

function parseBatch(value: string): number | null {
  const n = Number(value)
  return value.trim() !== '' && Number.isInteger(n) && n >= 1 && n <= 1000 ? n : null
}

function parseWait(value: string): number | null {
  const n = Number(value)
  return value.trim() !== '' && Number.isFinite(n) && n >= 0 && n <= 1440 ? Math.round(n * 60) : null
}

async function firstRecipient(campaignId: string): Promise<PreviewContact | null> {
  const page = await listRecipients(campaignId, { page: 1 })
  const first = page.items[0]
  if (!first) return null
  const contact = first.lead ? await getContact(first.lead).catch(() => null) : null
  return {
    name: contact?.name ?? first.name,
    email: contact?.email ?? first.email,
    company: contact?.company ?? '',
    phone: contact?.phone ?? '',
  }
}

function PreviewFrame({ html }: { html: string }) {
  const [height, setHeight] = useState(160)
  const doc = `<!doctype html><html><head><meta charset="utf-8"><style>html,body{margin:0}body{font:14px/1.55 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;overflow-wrap:anywhere}img{max-width:100%;height:auto}p{margin:0 0 .8em}</style></head><body>${html}</body></html>`
  const measure = (event: SyntheticEvent<HTMLIFrameElement>) => {
    const root = event.currentTarget.contentDocument?.documentElement
    if (root) setHeight(Math.min(560, Math.max(80, root.scrollHeight)))
  }
  return (
    <iframe
      title="Message preview"
      sandbox="allow-same-origin"
      srcDoc={doc}
      onLoad={measure}
      style={{ height }}
      className="w-full border-0 bg-transparent"
    />
  )
}

export default function ReviewStep({ draft, values, recipients, contactsPath }: ReviewStepProps) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const saved = useRef({ batch: draft.batch_size, delay: draft.delay_between_batches })
  const [batch, setBatch] = useState(String(draft.batch_size))
  const [wait, setWait] = useState(minutesText(draft.delay_between_batches))

  const accounts = useQuery({ queryKey: ['accounts'], queryFn: listEmailAccounts })
  const preview = useQuery({
    queryKey: ['campaigns', 'first-recipient', draft.id],
    queryFn: () => firstRecipient(draft.id),
    enabled: recipients > 0,
  })

  const account = accounts.data?.find((item) => item.id === values.senderId)
  const fromEmail = account?.email ?? draft.sender_email
  const senderName = account?.name || draft.sender_name

  const batchSize = parseBatch(batch)
  const delay = parseWait(wait)
  const estimate = estimateSend(recipients, batchSize ?? saved.current.batch, delay ?? saved.current.delay)

  const persistBatching = async () => {
    if (batchSize === null || delay === null) return
    if (batchSize === saved.current.batch && delay === saved.current.delay) return
    await updateCampaign(draft.id, { batch_size: batchSize, delay_between_batches: delay })
    saved.current = { batch: batchSize, delay }
  }

  const saveBatching = useMutation({
    mutationFn: persistBatching,
    onError: (error) => toast.error(apiMessage(error, "Couldn't save the batch settings.")),
  })

  const test = useMutation({
    mutationFn: () => sendTestEmail(draft.id),
    onSuccess: (to) => toast.success(`Test sent to ${to}`),
    onError: (error) => toast.error(apiMessage(error, "Couldn't send the test email.")),
  })

  const send = useMutation({
    mutationFn: async () => {
      await persistBatching()
      await sendCampaign(draft.id)
    },
    onSuccess: () => {
      toast.success(`Sending to ${plural(recipients, 'contact')}`)
      navigate(`/campaigns/${draft.id}`, { replace: true })
      void queryClient.invalidateQueries({ queryKey: ['campaigns'] })
    },
    onError: (error) => toast.error(apiMessage(error, "Couldn't start sending.")),
  })

  const rendered = useMemo(() => {
    const contact = preview.data
    if (!contact) return null
    const plain = { ...contact, sender_name: senderName }
    const safe = Object.fromEntries(Object.entries(plain).map(([key, value]) => [key, escapeHtml(value)]))
    return { name: contact.name || contact.email, subject: personalise(values.subject, plain), body: personalise(values.body, safe) }
  }, [preview.data, senderName, values.subject, values.body])

  if (recipients === 0) {
    return (
      <EmptyState
        icon={Users}
        tone="peach"
        title="No contacts picked"
        body="Pick who should get this campaign before you send it."
        action={<ButtonLink to={contactsPath}>Pick contacts</ButtonLink>}
      />
    )
  }

  const files = values.attachments
  const summary: [string, string][] = [
    ['Campaign', values.name],
    ['From', fromEmail],
    ['To', plural(recipients, 'contact')],
  ]
  if (files.length === 1) summary.push(['Attachment', files[0].name])
  if (files.length > 1) summary.push(['Attachments', `${files.length} files · ${formatBytes(attachmentsSize(files))}`])

  const batchError = batchSize === null ? 'Use 1 to 1000.' : undefined
  const waitError = delay === null ? 'Use 0 to 1440.' : undefined

  return (
    <>
      <div className="grid grid-cols-1 gap-4 lg:grid-flow-row-dense lg:grid-cols-5 lg:items-start lg:gap-6">
        <Card variant="soft" className="flex flex-col py-1 md:py-1 lg:col-span-2">
          {summary.map(([label, value], index) => (
            <div key={label} className={`flex justify-between gap-3 py-[11px] text-sm ${index < summary.length - 1 ? 'border-b-2 border-muted' : ''}`}>
              <span className="font-semibold text-muted-foreground">{label}</span>
              <span className="min-w-0 truncate text-right font-extrabold">{value}</span>
            </div>
          ))}
        </Card>

        {account?.needs_reconnect && (
          <div className="rounded-tile bg-tone-rose p-4 text-sm font-bold text-tone-rose-ink shadow-tile lg:col-span-2">
            This Gmail account needs reconnecting before it can send.{' '}
            <Link to="/settings/accounts" className="underline">Open Email accounts</Link>
          </div>
        )}

        <section className="flex flex-col gap-2 rounded-[26px] bg-card p-4 shadow-clay-sm md:p-5 lg:col-span-3 lg:col-start-3 lg:row-span-4 lg:row-start-1" aria-label="Preview">
          {preview.isPending ? (
            <Skeleton rows={2} height={48} />
          ) : !rendered ? (
            <p className="text-sm text-muted-foreground">The preview isn't available right now.</p>
          ) : (
            <>
              <span className="text-xs font-extrabold uppercase tracking-[.06em] text-primary">Preview for {rendered.name}</span>
              <span className="text-[15px] font-extrabold leading-snug">{rendered.subject}</span>
              <PreviewFrame html={rendered.body} />
              {files.length > 0 && (
                <ul aria-label="Attachments" className="flex flex-wrap gap-2 border-t-2 border-muted pt-3">
                  {files.map((file) => (
                    <li
                      key={file.path}
                      className="inline-flex max-w-full items-center gap-1.5 rounded-full bg-secondary px-3 py-1.5 text-[13px] font-bold shadow-clay-sm"
                    >
                      <Paperclip size={16} strokeWidth={2.2} className="shrink-0 text-muted-foreground" aria-hidden="true" />
                      <span className="truncate">{file.name}</span>
                      <span className="shrink-0 font-semibold text-muted-foreground">{formatBytes(file.size)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
        </section>

        <section className="flex flex-col gap-2.5 rounded-[24px] bg-tone-sky px-4 py-3.5 text-tone-sky-ink shadow-tile lg:col-span-2" aria-label="Sending speed">
          <div className="grid grid-cols-2 gap-2.5">
            <TextField
              label="Emails per batch"
              type="number"
              inputMode="numeric"
              min={1}
              max={1000}
              step={1}
              value={batch}
              onChange={(event) => setBatch(event.target.value)}
              onBlur={() => saveBatching.mutate()}
              error={batchError}
              className="!h-[46px]"
            />
            <TextField
              label="Minutes between"
              type="number"
              inputMode="decimal"
              min={0}
              max={1440}
              step="any"
              value={wait}
              onChange={(event) => setWait(event.target.value)}
              onBlur={() => saveBatching.mutate()}
              error={waitError}
              className="!h-[46px]"
            />
          </div>
          <p className="text-[13px] leading-snug">
            {estimate.batches === 1 ? 'Goes out in one batch' : `Goes out in ${estimate.batches.toLocaleString()} batches`} and finishes in{' '}
            {aboutDuration(estimate.minutes)}. Small batches keep Gmail happy.
          </p>
        </section>

        <Button
          variant="secondary"
          icon={MailCheck}
          onClick={() => test.mutate()}
          disabled={test.isPending}
          block
          className="!h-[50px] !text-[15px] !text-primary lg:col-span-2"
        >
          {test.isPending ? 'Sending test…' : 'Send me a test email first'}
        </Button>
      </div>

      <ActionBar>
        <Button
          size="lg"
          icon={Send}
          onClick={() => send.mutate()}
          disabled={send.isPending || batchSize === null || delay === null}
          className="flex-1 md:flex-none"
        >
          {send.isPending ? 'Starting…' : `Send to ${plural(recipients, 'contact')}`}
        </Button>
      </ActionBar>
    </>
  )
}
