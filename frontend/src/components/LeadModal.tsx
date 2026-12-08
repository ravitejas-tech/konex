import { useEffect } from 'react'
import { useQuery } from '@tanstack/react-query'
import { X, Trash2, Globe, Linkedin, Check, Send, Reply } from 'lucide-react'
import clsx from 'clsx'
import { LEAD_TAG_OPTIONS } from '../constants/leadTags'
import { listLeadMessages, type LeadMessage } from '../api/explee'
import { formatDateTime } from '../utils/date'

export interface LeadFormValues {
  name: string; email: string; company: string; phone: string
  title: string; industry: string; city: string; state: string
  country: string; linkedin_url: string; website: string
  source: string; category: string; tag: string; notes: string
}

interface Props {
  mode: 'add' | 'edit'
  leadId?: string
  form: LeadFormValues
  status?: string
  saving: boolean
  onChange: (name: keyof LeadFormValues, value: string) => void
  onSubmit: (e: React.FormEvent) => void
  onClose: () => void
  onDelete?: () => void
}

const TAG_STYLES: Record<string, string> = {
  Hot: 'data-[on=true]:border-destructive/60 data-[on=true]:bg-destructive/15 data-[on=true]:text-destructive',
  'High Priority': 'data-[on=true]:border-destructive/60 data-[on=true]:bg-destructive/15 data-[on=true]:text-destructive',
  Warm: 'data-[on=true]:border-primary/60 data-[on=true]:bg-primary/15 data-[on=true]:text-primary',
  Cold: 'data-[on=true]:border-sky-500/60 data-[on=true]:bg-sky-500/15 data-[on=true]:text-sky-400',
}

function Field({ label, children, span, hint }: { label: string; children: React.ReactNode; span?: boolean; hint?: string }) {
  return (
    <label className={clsx('block', span && 'sm:col-span-2')}>
      <span className="block text-[11px] font-semibold uppercase tracking-wider text-muted-foreground mb-1.5">{label}</span>
      {children}
      {hint && <span className="block text-xs text-muted-foreground mt-1">{hint}</span>}
    </label>
  )
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section>
      <h3 className="text-sm font-semibold mb-3">{title}</h3>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-3.5">{children}</div>
    </section>
  )
}

function Conversation({ messages }: { messages: LeadMessage[] }) {
  return (
    <section>
      <h3 className="text-sm font-semibold mb-1">Conversation</h3>
      <p className="text-xs text-muted-foreground mb-3">Synced from Explee · {messages.length} emails</p>
      <ol className="space-y-2.5">
        {messages.map((m) => {
          const reply = m.direction === 'reply'
          return (
            <li key={m.id} className={clsx('rounded-xl border p-3.5', reply ? 'border-primary/30 bg-primary/5' : 'border-border bg-background/40')}>
              <div className="flex items-center gap-2 text-xs text-muted-foreground mb-1.5">
                {reply ? <Reply size={12} className="text-primary" /> : <Send size={12} />}
                <span className="font-medium text-foreground truncate">{reply ? 'They replied' : m.from_email || 'We sent'}</span>
                {reply && m.intent && (
                  <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-primary/15 text-primary capitalize">{m.intent.replace(/_/g, ' ')}</span>
                )}
                <span className="ml-auto whitespace-nowrap">{formatDateTime(m.sent_at)}</span>
              </div>
              {m.subject && <div className="text-sm font-medium mb-1">{m.subject}</div>}
              <p className="text-sm text-muted-foreground whitespace-pre-wrap break-words">{m.body_text}</p>
            </li>
          )
        })}
      </ol>
    </section>
  )
}

const initials = (name: string) =>
  name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]?.toUpperCase()).join('') || '?'

export default function LeadModal({ mode, leadId, form, status, saving, onChange, onSubmit, onClose, onDelete }: Props) {
  const { data: messages = [] } = useQuery({
    queryKey: ['lead-messages', leadId],
    queryFn: () => listLeadMessages(leadId!),
    enabled: mode === 'edit' && !!leadId,
  })

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const input = (name: keyof LeadFormValues, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <input
      value={form[name]}
      onChange={(e) => onChange(name, e.target.value)}
      className="field"
      {...props}
    />
  )
  const selectedTag = LEAD_TAG_OPTIONS.find((t) => t.value === form.tag)

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center modal-backdrop p-4" onMouseDown={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        className="w-full max-w-2xl max-h-[92vh] flex flex-col rounded-2xl border border-border bg-card shadow-2xl"
        onMouseDown={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start gap-4 px-6 pt-5 pb-4 border-b border-border">
          <div className="h-11 w-11 shrink-0 rounded-full bg-primary/15 text-primary flex items-center justify-center text-sm font-bold">
            {mode === 'edit' ? initials(form.name) : '+'}
          </div>
          <div className="min-w-0 flex-1">
            <h2 className="text-lg font-semibold leading-tight truncate">
              {mode === 'edit' ? form.name || 'Lead' : 'New lead'}
            </h2>
            <p className="text-sm text-muted-foreground truncate">
              {mode === 'edit'
                ? [form.title, form.company].filter(Boolean).join(' · ') || form.email
                : 'Add a contact to your leads list'}
            </p>
            {mode === 'edit' && (
              <div className="flex items-center gap-2 mt-2">
                {status && <span className="text-[11px] px-2 py-0.5 rounded-full bg-muted-foreground/15 text-muted-foreground font-medium capitalize">{status}</span>}
                {form.linkedin_url && (
                  <a href={form.linkedin_url} target="_blank" rel="noreferrer" title="Open LinkedIn" className="text-muted-foreground hover:text-primary transition-colors">
                    <Linkedin size={14} />
                  </a>
                )}
                {form.website && (
                  <a href={form.website} target="_blank" rel="noreferrer" title="Open website" className="text-muted-foreground hover:text-primary transition-colors">
                    <Globe size={14} />
                  </a>
                )}
              </div>
            )}
          </div>
          <button onClick={onClose} aria-label="Close" className="p-1.5 -mr-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted-foreground/10 transition-colors">
            <X size={18} />
          </button>
        </div>

        <form onSubmit={onSubmit} className="flex-1 min-h-0 flex flex-col">
          <div className="flex-1 overflow-y-auto px-6 py-5 space-y-7">
            <section>
              <h3 className="text-sm font-semibold mb-1">Pipeline qualification</h3>
              <p className="text-xs text-muted-foreground mb-3">
                {selectedTag?.autoQualifies
                  ? 'This tag creates an outreach deal in the Pipeline automatically.'
                  : 'Hot, Warm and High Priority leads are added to the Pipeline automatically.'}
              </p>
              <div className="flex flex-wrap gap-2">
                {[{ value: '', filterLabel: 'None' }, ...LEAD_TAG_OPTIONS].map((t) => {
                  const on = form.tag === t.value
                  return (
                    <button
                      key={t.value || 'none'}
                      type="button"
                      data-on={on}
                      onClick={() => onChange('tag', t.value)}
                      className={clsx(
                        'inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full border text-sm font-medium transition-colors',
                        'border-input text-muted-foreground hover:text-foreground hover:border-muted-foreground',
                        t.value ? TAG_STYLES[t.value] : 'data-[on=true]:bg-muted-foreground/15 data-[on=true]:text-foreground data-[on=true]:border-muted-foreground/50',
                      )}
                    >
                      {on && <Check size={12} />}
                      {t.value || 'None'}
                    </button>
                  )
                })}
              </div>
            </section>

            <Section title="Contact">
              <Field label="Full name *" span>{input('name', { required: true, placeholder: 'Full name', autoFocus: mode === 'add' })}</Field>
              <Field label="Email *">{input('email', { required: true, type: 'email', placeholder: 'name@company.com', disabled: mode === 'edit' })}</Field>
              <Field label="Phone">{input('phone', { placeholder: '+1 555 000 0000' })}</Field>
            </Section>

            <Section title="Company">
              <Field label="Company">{input('company', { placeholder: 'Company name' })}</Field>
              <Field label="Job title">{input('title', { placeholder: 'e.g. Sales Manager' })}</Field>
              <Field label="Industry">{input('industry', { placeholder: 'e.g. Furniture' })}</Field>
              <Field label="Category">{input('category', { placeholder: 'e.g. Bespoke' })}</Field>
            </Section>

            <Section title="Location">
              <Field label="City">{input('city', { placeholder: 'City' })}</Field>
              <Field label="State / Province">{input('state', { placeholder: 'State / Province' })}</Field>
              <Field label="Country" span>{input('country', { placeholder: 'Country' })}</Field>
            </Section>

            <Section title="Online & source">
              <Field label="LinkedIn">{input('linkedin_url', { placeholder: 'https://linkedin.com/in/…' })}</Field>
              <Field label="Website">{input('website', { placeholder: 'https://…' })}</Field>
              <Field label="Source" span>{input('source', { placeholder: 'e.g. Norway Furniture.csv' })}</Field>
            </Section>

            <section>
              <h3 className="text-sm font-semibold mb-3">Notes</h3>
              <textarea
                value={form.notes}
                onChange={(e) => onChange('notes', e.target.value)}
                rows={3}
                placeholder="Anything worth remembering about this lead…"
                className="field resize-none"
              />
            </section>

            {messages.length > 0 && <Conversation messages={messages} />}
          </div>

          {/* Footer */}
          <div className="flex items-center justify-between gap-3 px-6 py-4 border-t border-border bg-background/40 rounded-b-2xl">
            {onDelete ? (
              <button type="button" onClick={onDelete} className="flex items-center gap-1.5 text-sm text-muted-foreground hover:text-destructive transition-colors">
                <Trash2 size={14} />
                Delete
              </button>
            ) : <span />}
            <div className="flex gap-2">
              <button type="button" onClick={onClose} className="px-4 py-2 text-sm rounded-lg border border-input hover:bg-muted-foreground/10 transition-colors">
                Cancel
              </button>
              <button type="submit" disabled={saving} className="button-primary px-5 py-2 text-sm rounded-lg font-medium disabled:opacity-50">
                {saving ? 'Saving…' : mode === 'edit' ? 'Save changes' : 'Add lead'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  )
}
