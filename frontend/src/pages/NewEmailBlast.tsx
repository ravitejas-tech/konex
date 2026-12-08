import { useState, FormEvent, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import { Link } from 'react-router-dom'
import { Upload, Download } from 'lucide-react'
import api from '../api/client'
import { createRecord, listRecords } from '../api/records'
import type { LeadImportPreview, SenderAccount, EmailTemplate } from '../types'
import EmailEditor from '../components/EmailEditor'
import { attachListToBlast, listEmailLists } from '../api/emailLists'

type PocketBaseSender = Omit<SenderAccount, 'id'> & { id: string }
type PocketBaseTemplate = Omit<EmailTemplate, 'id'> & { id: string }

const CSV_TEMPLATE = `name,email,company\nJohn Smith,john@example.com,Acme Furniture\nJane Doe,jane@example.com,Modern Interiors\n`

function downloadCsvTemplate() {
  const blob = new Blob([CSV_TEMPLATE], { type: 'text/csv' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = 'scoutr-recipients-template.csv'
  a.click()
  URL.revokeObjectURL(url)
}

const DEFAULT_SUBJECT = "A 3D configurator so realistic, it feels like standing in the showroom."

export default function NewEmailBlast() {
  const navigate = useNavigate()
  const qc = useQueryClient()
  const fileRef = useRef<HTMLInputElement>(null)

  const { data: senders = [], isLoading: loadingSenders } = useQuery<PocketBaseSender[]>({
    queryKey: ['senders'],
    queryFn: async () => (await api.get('/senders')).data,
  })

  const { data: templates = [] } = useQuery<PocketBaseTemplate[]>({
    queryKey: ['email-templates'],
    queryFn: () => listRecords<PocketBaseTemplate>('email_templates', { sort: 'name' }),
  })

  const defaultSenderId = senders.find((s) => s.is_default)?.id ?? senders[0]?.id

  const [form, setForm] = useState({
    name: '',
    subject: DEFAULT_SUBJECT,
    body_html: '',
    sender_account_id: '',
    batch_size: '',
    delay_between_batches: '',
  })

  const [selectedTemplateId, setSelectedTemplateId] = useState('')

  const [showSaveTemplate, setShowSaveTemplate] = useState(false)
  const [templateName, setTemplateName] = useState('')

  const saveTemplate = useMutation({
    mutationFn: (name: string) =>
      createRecord('email_templates', {
        name,
        subject: form.subject,
        body_html: form.body_html,
        body_text: '',
        category: '',
        is_system: false,
        created: new Date().toISOString(),
      }),
  })

  const senderId = form.sender_account_id || defaultSenderId || ''

  // Recipients come from an uploaded CSV or from a saved list of leads.
  const [recipientSource, setRecipientSource] = useState<'csv' | 'list'>('csv')
  const [listId, setListId] = useState('')
  const { data: lists = [] } = useQuery({ queryKey: ['email-lists'], queryFn: listEmailLists })
  const selectedList = lists.find((l) => l.id === listId)

  const [csvFile, setCsvFile] = useState<File | null>(null)
  const [preview, setPreview] = useState<LeadImportPreview | null>(null)
  const [previewTab, setPreviewTab] = useState<'valid' | 'invalid'>('valid')
  const [validating, setValidating] = useState(false)

  const handleCsvChange = async (file: File) => {
    setCsvFile(file)
    setValidating(true)
    try {
      const fd = new FormData()
      fd.append('file', file)
      const { data } = await api.post<LeadImportPreview>('/email/validate-csv', fd)
      setPreview(data)
    } catch {
      toast.error('Failed to validate CSV')
    } finally {
      setValidating(false)
    }
  }

  const createBlast = useMutation({
    mutationFn: async () => {
      const payload: Record<string, unknown> = {
        name: form.name,
        subject: form.subject,
        body_html: form.body_html,
        body_text: '',
        sender_account_id: senderId,
      }
      if (form.batch_size) payload.batch_size = parseInt(form.batch_size, 10)
      if (form.delay_between_batches) payload.delay_between_batches = parseInt(form.delay_between_batches, 10)

      const { data: blast } = await api.post('/email-blasts', payload)

      if (recipientSource === 'list') {
        await attachListToBlast(String(blast.id), listId)
      } else if (csvFile) {
        const fd = new FormData()
        fd.append('file', csvFile)
        await api.post(`/email/campaigns/${blast.id}/attach-csv`, fd)
      }
      return blast
    },
    onSuccess: (blast) => {
      qc.invalidateQueries({ queryKey: ['email-blasts'] })
      toast.success('Email blast created')
      navigate(`/email-blasts/${blast.id}`)
    },
    onError: () => toast.error('Failed to create email blast'),
  })

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault()
    if (!senderId) { toast.error('Please add a sender account first'); return }
    if (recipientSource === 'list') {
      if (!selectedList) { toast.error('Please select a list'); return }
      if (selectedList.member_count === 0) { toast.error('The selected list has no leads'); return }
    } else {
      if (!csvFile) { toast.error('Please upload a CSV file'); return }
      if (!preview || preview.valid_count === 0) { toast.error('No valid recipients in CSV'); return }
    }

    // If the user composed this email from scratch (no existing template),
    // offer to save it as a reusable template before sending.
    if (selectedTemplateId === '' && form.body_html.trim()) {
      setTemplateName(form.name)
      setShowSaveTemplate(true)
      return
    }
    createBlast.mutate()
  }

  const handleSaveTemplateAndBlast = async () => {
    if (!templateName.trim()) { toast.error('Please enter a template name'); return }
    try {
      await saveTemplate.mutateAsync(templateName.trim())
      qc.invalidateQueries({ queryKey: ['email-templates'] })
      toast.success('Template saved')
    } catch {
      toast.error('Failed to save template')
      return
    }
    setShowSaveTemplate(false)
    createBlast.mutate()
  }

  const handleSkipAndBlast = () => {
    setShowSaveTemplate(false)
    createBlast.mutate()
  }

  return (
    <div className="max-w-6xl">
      <div className="mb-6">
        <h1 className="text-2xl font-bold">New Email Blast</h1>
        <p className="text-sm text-muted-foreground mt-0.5">Set up your email blast</p>
      </div>

      <form onSubmit={handleSubmit} className="space-y-6">
        {/* Basic info */}
        <div className="surface p-6 space-y-4">
          <h2 className="font-semibold text-sm">Blast details</h2>

          <Field label="Blast name">
            <input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })}
              placeholder="e.g. Furniture Outreach Mar 2026"
              className="input" />
          </Field>

          {templates.length > 0 && (
            <Field label="Start from template (Optional)">
              <select
                value={selectedTemplateId}
                onChange={(e) => {
                  const id = e.target.value
                  setSelectedTemplateId(id)
                  if (id) {
                    const t = templates.find((temp) => temp.id === id)
                    if (t) {
                      setForm({
                        ...form,
                        subject: t.subject,
                        body_html: t.body_html,
                      })
                      toast.success(`Pre-filled template: ${t.name}`)
                    }
                  }
                }}
                className="input border-primary/45 focus:ring-primary"
              >
                <option value={0}>-- Select a Template --</option>
                {templates.some(t => t.is_system) && (
                  <optgroup label="System Presets">
                    {templates.filter(t => t.is_system).map(t => (
                      <option key={t.id} value={t.id}>{t.name} ({t.category || 'No Category'})</option>
                    ))}
                  </optgroup>
                )}
                {templates.some(t => !t.is_system) && (
                  <optgroup label="My Templates">
                    {templates.filter(t => !t.is_system).map(t => (
                      <option key={t.id} value={t.id}>{t.name} ({t.category || 'No Category'})</option>
                    ))}
                  </optgroup>
                )}
              </select>
            </Field>
          )}

          <Field label="Email subject">
            <input required value={form.subject} onChange={(e) => setForm({ ...form, subject: e.target.value })}
              className="input" />
          </Field>

          <Field label="Sender account">
            {loadingSenders ? (
              <div className="input text-muted-foreground text-sm">Loading…</div>
            ) : senders.length === 0 ? (
              <div className="text-sm text-destructive">
                No sender accounts configured.{' '}
                <a href="/senders" className="underline text-primary">Add one in Settings</a>.
              </div>
            ) : (
              <select
                required
                value={senderId}
                onChange={(e) => setForm({ ...form, sender_account_id: e.target.value })}
                className="input"
              >
                {senders.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} &lt;{s.email}&gt;{s.is_default ? ' (default)' : ''}
                  </option>
                ))}
              </select>
            )}
          </Field>
        </div>

        {/* Sending settings */}
        <div className="surface p-6 space-y-4">
          <div>
            <h2 className="font-semibold text-sm">Sending settings</h2>
            <p className="text-xs text-muted-foreground mt-0.5">Leave blank to use system defaults (100 emails/batch, 20s delay)</p>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <Field label="Batch size (emails per batch)">
              <input
                type="number" min={1} max={500}
                value={form.batch_size}
                onChange={(e) => setForm({ ...form, batch_size: e.target.value })}
                placeholder="Default: 100"
                className="input"
              />
            </Field>
            <Field label="Delay between batches (seconds)">
              <input
                type="number" min={0} max={3600}
                value={form.delay_between_batches}
                onChange={(e) => setForm({ ...form, delay_between_batches: e.target.value })}
                placeholder="Default: 20"
                className="input"
              />
            </Field>
          </div>
        </div>

        {/* Email body */}
        <div className="surface p-6">
          <h2 className="font-semibold text-sm mb-4">Email body</h2>
          <div className="h-[550px]">
            <EmailEditor
              value={form.body_html}
              onChange={(val) => setForm({ ...form, body_html: val })}
              subject={form.subject}
              placeholder="Design your beautiful email template visually using the rich text tools inside the Visual Editor tab…"
            />
          </div>
        </div>

        {/* Recipients */}
        <div className="surface p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-semibold text-sm">Recipients</h2>
            <div className="inline-flex rounded-lg border border-border p-0.5 text-xs font-medium" role="tablist" aria-label="Recipient source">
              {([['csv', 'Upload CSV'], ['list', 'Select list']] as const).map(([value, label]) => (
                <button
                  key={value} type="button" role="tab" aria-selected={recipientSource === value}
                  onClick={() => setRecipientSource(value)}
                  className={`rounded-md px-3 py-1.5 transition-colors ${
                    recipientSource === value ? 'bg-muted text-foreground' : 'text-muted-foreground hover:text-foreground'
                  }`}
                >{label}</button>
              ))}
            </div>
          </div>

          {recipientSource === 'list' ? (
            <div className="space-y-3">
              <Field label="Send to list">
                <select value={listId} onChange={(e) => setListId(e.target.value)} className="input" aria-label="Send to list">
                  <option value="">-- Select a list --</option>
                  {lists.map((l) => (
                    <option key={l.id} value={l.id}>{l.name} ({l.member_count} lead{l.member_count === 1 ? '' : 's'})</option>
                  ))}
                </select>
              </Field>
              {lists.length === 0 ? (
                <p className="text-xs text-muted-foreground">
                  You have no lists yet. <Link to="/email-blasts/lists" className="text-primary hover:underline">Create one</Link> and add leads to it.
                </p>
              ) : selectedList ? (
                <p className="text-xs text-muted-foreground">
                  {selectedList.member_count === 0
                    ? 'This list has no leads yet. '
                    : `The blast will be sent to the ${selectedList.member_count} lead${selectedList.member_count === 1 ? '' : 's'} in this list as it is now. `}
                  <Link to="/email-blasts/lists" className="text-primary hover:underline">Manage lists</Link>
                </p>
              ) : null}
            </div>
          ) : (
          <>
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-muted-foreground">Recipients CSV</span>
            <button
              type="button"
              onClick={downloadCsvTemplate}
              className="flex items-center gap-1.5 text-xs text-primary hover:underline"
            >
              <Download size={12} />
              Download template
            </button>
          </div>
          <p className="text-xs text-muted-foreground">CSV must have <code className="bg-muted px-1 rounded">name</code> and <code className="bg-muted px-1 rounded">email</code> columns. Optionally <code className="bg-muted px-1 rounded">company</code>.</p>

          <div
            onClick={() => fileRef.current?.click()}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f) handleCsvChange(f) }}
            className="border-2 border-dashed border-border rounded-xl p-8 text-center cursor-pointer hover:border-primary transition-colors"
          >
            <Upload size={20} className="mx-auto text-muted-foreground mb-2" />
            {csvFile ? (
              <p className="text-sm font-medium text-foreground">{csvFile.name}</p>
            ) : (
              <p className="text-sm text-muted-foreground">Click or drag & drop a CSV file</p>
            )}
            <input ref={fileRef} type="file" accept=".csv" className="hidden"
              onChange={(e) => { const f = e.target.files?.[0]; if (f) handleCsvChange(f) }} />
          </div>

          {validating && <p className="text-xs text-muted-foreground">Validating…</p>}

          {preview && (
            <div className="space-y-4">
              <div className="flex border-b border-border text-sm">
                <button
                  type="button"
                  onClick={() => setPreviewTab('valid')}
                  className={`px-4 py-2 font-medium border-b-2 transition-colors ${
                    previewTab === 'valid'
                      ? 'border-primary text-primary'
                      : 'border-transparent text-muted-foreground hover:text-foreground'
                  }`}
                >
                  Valid Recipients ({preview.valid_count})
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewTab('invalid')}
                  className={`px-4 py-2 font-medium border-b-2 transition-colors ${
                    previewTab === 'invalid'
                      ? 'border-primary text-primary'
                      : 'border-transparent text-muted-foreground hover:text-foreground'
                  }`}
                >
                  Errors & Skipped ({preview.invalid_count + preview.duplicate_count})
                </button>
              </div>

              {previewTab === 'valid' ? (
                preview.valid_count === 0 ? (
                  <p className="text-xs text-muted-foreground px-1 py-1">No valid recipients found inside this file.</p>
                ) : (
                  <div className="max-h-56 overflow-y-auto border border-border rounded-lg">
                    <table className="w-full text-xs">
                      <thead className="bg-muted">
                        <tr>
                          <th className="px-3 py-2 text-left text-muted-foreground font-medium w-16">Row</th>
                          <th className="px-3 py-2 text-left text-muted-foreground font-medium">Name</th>
                          <th className="px-3 py-2 text-left text-muted-foreground font-medium">Email</th>
                          <th className="px-3 py-2 text-left text-muted-foreground font-medium">Company</th>
                        </tr>
                      </thead>
                      <tbody>
                        {preview.rows.filter((r) => r.valid).map((row) => (
                          <tr key={row.row_number} className="border-t border-border hover:bg-muted/20">
                            <td className="px-3 py-2 text-muted-foreground">{row.row_number}</td>
                            <td className="px-3 py-2 font-medium">{row.name}</td>
                            <td className="px-3 py-2">{row.email}</td>
                            <td className="px-3 py-2 text-muted-foreground">{row.company || '—'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )
              ) : (
                (preview.invalid_count + preview.duplicate_count) === 0 ? (
                  <p className="text-xs text-muted-foreground px-1 py-1">All rows validated perfectly! No errors found.</p>
                ) : (
                  <div className="max-h-56 overflow-y-auto border border-border rounded-lg">
                    <table className="w-full text-xs">
                      <thead className="bg-muted">
                        <tr>
                          <th className="px-3 py-2 text-left text-destructive font-semibold w-16">Row</th>
                          <th className="px-3 py-2 text-left text-destructive font-semibold">Name</th>
                          <th className="px-3 py-2 text-left text-destructive font-semibold">Email</th>
                          <th className="px-3 py-2 text-left text-destructive font-semibold">Issue / Reason</th>
                        </tr>
                      </thead>
                      <tbody>
                        {preview.rows.filter((r) => !r.valid).map((row) => (
                          <tr key={row.row_number} className="border-t border-border hover:bg-muted/20">
                            <td className="px-3 py-2 text-muted-foreground">{row.row_number}</td>
                            <td className="px-3 py-2">{row.name || '—'}</td>
                            <td className="px-3 py-2">{row.email || '—'}</td>
                            <td className="px-3 py-2 text-destructive font-medium">{row.error}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )
              )}
            </div>
          )}
                  </>
          )}
        </div>

        <div className="flex gap-3">
          <button type="submit" disabled={createBlast.isPending}
            className="button-primary rounded-lg px-6 py-2 text-sm font-medium transition-colors disabled:opacity-60">
            {createBlast.isPending ? 'Creating…' : 'Create blast'}
          </button>
          <button type="button" onClick={() => navigate('/email-blasts')}
            className="border border-border text-foreground rounded-lg px-6 py-2 text-sm font-medium hover:bg-muted transition-colors">
            Cancel
          </button>
        </div>
      </form>

      {showSaveTemplate && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="surface w-full max-w-md p-6 space-y-4">
            <div>
              <h3 className="font-semibold text-base">Save this email as a template?</h3>
              <p className="text-sm text-muted-foreground mt-1">
                You didn't start from an existing template. Save this design so you
                can reuse it for future blasts.
              </p>
            </div>

            <Field label="Template name">
              <input
                autoFocus
                value={templateName}
                onChange={(e) => setTemplateName(e.target.value)}
                placeholder="e.g. Furniture Outreach v1"
                className="input"
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault()
                    handleSaveTemplateAndBlast()
                  }
                }}
              />
            </Field>

            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={handleSkipAndBlast}
                disabled={saveTemplate.isPending || createBlast.isPending}
                className="border border-border text-foreground rounded-lg px-4 py-2 text-sm font-medium hover:bg-muted transition-colors disabled:opacity-60"
              >
                Skip &amp; create blast
              </button>
              <button
                type="button"
                onClick={handleSaveTemplateAndBlast}
                disabled={saveTemplate.isPending || createBlast.isPending}
                className="button-primary rounded-lg px-4 py-2 text-sm font-medium transition-colors disabled:opacity-60"
              >
                {saveTemplate.isPending ? 'Saving…' : 'Save & create blast'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <label className="block text-xs font-medium text-muted-foreground mb-1">{label}</label>
      {children}
    </div>
  )
}
