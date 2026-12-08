import { useState, useRef, FormEvent, useEffect, useMemo } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import {
  FileText,
  PenLine,
  ArrowLeft,
  Paperclip,
  X,
  Sparkles,
  Calendar,
  UserCheck,
  GitBranch,
} from 'lucide-react'
import api from '../api/client'
import proposalApi, { getProposalLead, PROPOSAL_INTEGRATION_NOTICE } from '../api/proposals'
import { listSenders, type PocketBaseSenderAccount } from '../api/senders'
import { createLead, listLeads, type PocketBaseLead } from '../api/leads'
import type { NativeProposalList as ProposalListResponse } from '../api/proposals'
import { useNextProposalNumber, NEXT_PROPOSAL_NUMBER_KEY } from '../lib/proposalNumber'
import EmailEditor from '../components/EmailEditor'
import LeadSearchSelect from '../components/LeadSearchSelect'
import LiveProposalPreview, { renderSubjectVariables } from '../components/LiveProposalPreview'
import { useEmailTemplates } from '../lib/useEmailTemplates'

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const parseEmails = (raw: string): string[] =>
  raw.split(/[,;\s]+/).map((e) => e.trim()).filter(Boolean)

const MAX_ATTACH_BYTES = 15 * 1024 * 1024
const fmtSize = (b: number) =>
  b >= 1024 * 1024 ? `${(b / 1024 / 1024).toFixed(1)} MB` : `${Math.ceil(b / 1024)} KB`

type ContentMode = 'template' | 'write'

export default function NewProposal() {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const qc = useQueryClient()

  const { data: senders = [], isLoading: loadingSenders } = useQuery<PocketBaseSenderAccount[]>({
    queryKey: ['senders'],
    queryFn: listSenders,
  })
  const { data: templates = [] } = useEmailTemplates()

  const defaultSenderId = senders.find((s) => s.is_default)?.id ?? senders[0]?.id

  const [lead, setLead] = useState<PocketBaseLead | null>(null)
  const [senderId, setSenderId] = useState('')
  const [cc, setCc] = useState('')
  const [bcc, setBcc] = useState('')
  const [deadline, setDeadline] = useState('')
  const [reminder, setReminder] = useState('')
  const [proposalNumber, setProposalNumber] = useState('')

  const [mode, setMode] = useState<ContentMode>('template')
  const [templateId, setTemplateId] = useState('')
  const [subject, setSubject] = useState('')
  const [bodyHtml, setBodyHtml] = useState('')
  const [attachments, setAttachments] = useState<File[]>([])
  const [attachmentError, setAttachmentError] = useState('')
  const fileRef = useRef<HTMLInputElement>(null)

  // Warn before creating a duplicate: a lead's revised proposal belongs in its existing
  // proposal (same email thread), not in a new disconnected one.
  const { data: openForLead } = useQuery<ProposalListResponse>({
    queryKey: ['proposals', 'open-for-lead', lead?.id],
    queryFn: () => proposalApi.get('/proposals/', { params: { lead_id: lead!.id, open_only: true, limit: 5 } }).then((r) => r.data),
    enabled: !!lead?.id,
  })
  const openProposals = openForLead?.items ?? []
  const [separateReason, setSeparateReason] = useState('')

  useEffect(() => {
    const leadId = searchParams.get('lead_id')
    const dealId = searchParams.get('deal_id')
    const leadEmail = searchParams.get('lead_email')
    const leadName = searchParams.get('lead_name')
    const title = searchParams.get('title')

    const templateIdParam = searchParams.get('template_id')
    const subjectParam = searchParams.get('subject')

    if (templateIdParam) {
      setTemplateId(templateIdParam)
      setMode('template')
    } else if (subjectParam) {
      setSubject(subjectParam)
      setMode('write')
    } else if (title && !subject) {
      setSubject(`Proposal: ${title}`)
      setMode('write')
    }

    if (lead) return

    const resolveLead = async () => {
      // 1. By direct lead_id if provided
      if (leadId) {
        try {
          const resolved = await getProposalLead(leadId)
          if (resolved) {
            setLead(resolved)
            return
          }
        } catch (err) {
          console.warn('Could not fetch lead by lead_id', err)
        }
      }

      // 2. By deal_id if provided (fetch deal to check for linked lead or contact)
      let resolvedEmail = leadEmail
      let resolvedName = leadName
      if (dealId) {
        try {
          const dRes = await api.get(`/pipeline/${dealId}`)
          const d = dRes.data
          if (d?.lead_id) {
            const resolved = await getProposalLead(d.lead_id)
            if (resolved) {
              setLead(resolved)
              return
            }
          }
          if (!resolvedEmail && d?.contact_email) resolvedEmail = d.contact_email
          if (!resolvedName && d?.contact_name) resolvedName = d.contact_name
        } catch (err) {
          console.warn('Could not fetch deal by deal_id', err)
        }
      }

      // 3. By lead_email lookup
      if (resolvedEmail) {
        try {
          const cleanEmail = resolvedEmail.trim().toLowerCase()
          const searchRes = await listLeads({ page: 1, perPage: 10, search: cleanEmail })
          const items = searchRes.items
          const exact = items.find((l) => l.email?.trim().toLowerCase() === cleanEmail)
          if (exact) {
            setLead(exact)
            return
          }
          if (items.length > 0) {
            setLead(items[0])
            return
          }

          // 4. If no lead exists with this email, create one so the proposal form has a valid lead
          const created = await createLead({
            name: resolvedName || title || 'Contact',
            email: cleanEmail,
            company: title || '',
            status: 'contacted',
          })
          if (created) {
            setLead(created)
            return
          }
        } catch (err) {
          console.warn('Could not resolve or create lead for proposal', err)
        }
      }
    }

    resolveLead()
  }, [searchParams])

  // Suggest the next free number once; after that the user's edit wins
  const { data: nextNumber } = useNextProposalNumber(true)
  useEffect(() => {
    if (nextNumber) setProposalNumber((prev) => prev || nextNumber)
  }, [nextNumber])

  const addFiles = (list: FileList | null) => {
    if (!list) return
    const next = [...attachments, ...Array.from(list)]
    const total = next.reduce((s, f) => s + f.size, 0)
    if (total > MAX_ATTACH_BYTES) {
      const msg =
        'The total attachment size exceeds the 15 MB limit. Please remove some files or upload smaller attachments.'
      setAttachmentError(msg)
      toast.error(msg)
      return
    }
    setAttachmentError('')
    setAttachments(next)
  }

  const effectiveSenderId = senderId || defaultSenderId || ''
  const selectedSender = useMemo(
    () => senders.find((s) => s.id === effectiveSenderId) || null,
    [senders, effectiveSenderId]
  )
  const selectedTemplate = useMemo(
    () => templates.find((t) => String(t.id) === templateId) ?? null,
    [templates, templateId]
  )

  // Compute live raw subject & HTML body based on selected mode
  const rawSubject = mode === 'template' ? selectedTemplate?.subject || '' : subject
  const rawBodyHtml = mode === 'template' ? selectedTemplate?.body_html || '' : bodyHtml

  const createProposal = useMutation({
    mutationFn: () => {
      const payload: Record<string, unknown> = {
        lead_id: lead!.id,
        sender_account_id: effectiveSenderId,
        cc_emails: parseEmails(cc),
        bcc_emails: parseEmails(bcc),
        deadline: deadline ? new Date(deadline).toISOString() : null,
        reminder_date: reminder ? new Date(reminder).toISOString() : null,
        separate_reason: openProposals.length > 0 ? separateReason.trim() : null,
        proposal_number: proposalNumber.trim() || null,
        deal_id: searchParams.get('deal_id'),
      }
      if (mode === 'template') {
        payload.template_id = templateId
      } else {
        payload.subject = subject
        payload.body_html = bodyHtml
      }
      const fd = new FormData()
      fd.append('payload', JSON.stringify(payload))
      attachments.forEach((f) => fd.append('files', f))
      return proposalApi.post('/proposals/', fd)
    },
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: ['proposals'] })
      qc.invalidateQueries({ queryKey: NEXT_PROPOSAL_NUMBER_KEY })
      const status = res.data?.status
      if (status === 'sent') {
        toast.success('Proposal approved and emailed to the client')
      } else if (status === 'pending_approval') {
        toast.success('Proposal submitted for authority approval (Admin & Accounts Team)')
      } else {
        toast.success('Proposal created')
      }
      navigate('/proposals')
    },
    onError: (err: any) => {
      const createdId = err?.response?.headers?.['x-proposal-id']
      if (createdId) {
        // Saved, but the email or its files failed — open it so it can be fixed or dispatched.
        qc.invalidateQueries({ queryKey: ['proposals'] })
        toast.error(err.response.data?.detail || 'Proposal saved, but the email could not be sent.')
        navigate(`/proposals/${createdId}`)
      } else if (err?.response?.status === 413) {
        const msg =
          'The total attachment size exceeds the 15 MB limit. Please remove some files or upload smaller attachments.'
        setAttachmentError(msg)
        toast.error(msg)
      } else if (err?.response?.status === 409) {
        // Number taken — offer the next free one; the user can still change it
        toast.error(err.response.data?.detail || 'That proposal number is already used')
        qc.invalidateQueries({ queryKey: NEXT_PROPOSAL_NUMBER_KEY })
        proposalApi.get('/proposals/next-number').then((r) => setProposalNumber(r.data.proposal_number))
      } else {
        toast.error(err?.response?.data?.detail || 'Failed to create proposal')
      }
    },
  })

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault()
    if (!lead) {
      toast.error('Please select a lead')
      return
    }
    if (!effectiveSenderId) {
      toast.error('Please add a sender account first')
      return
    }
    if (mode === 'template' && !templateId) {
      toast.error('Please select a proposal template')
      return
    }
    if (mode === 'write' && (!subject.trim() || !bodyHtml.trim())) {
      toast.error('Please write a subject and email body')
      return
    }
    const emails = [...parseEmails(cc), ...parseEmails(bcc)]
    const bad = emails.find((em) => !EMAIL_RE.test(em))
    if (bad) {
      toast.error(`Invalid email address: ${bad}`)
      return
    }
    if (deadline && reminder && new Date(reminder) > new Date(deadline)) {
      toast.error('Reminder date must be on or before the deadline')
      return
    }
    if (openProposals.length > 0 && !separateReason.trim()) {
      toast.error('This lead already has an open proposal — revise it, or say why this one is separate')
      return
    }
    createProposal.mutate()
  }

  return (
    <div className="max-w-7xl mx-auto pb-12">
      <p role="status" className="surface p-3 mb-4 text-sm text-muted-foreground">{PROPOSAL_INTEGRATION_NOTICE}</p>
      <button
        onClick={() => navigate('/proposals')}
        className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground mb-4 transition-colors"
      >
        <ArrowLeft size={15} /> Back to Proposals
      </button>

      <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Create Proposal</h1>
          <p className="text-sm text-muted-foreground mt-0.5">
            Configure and send a proposal to a lead with real-time dynamic preview
          </p>
        </div>
        <div className="flex items-center gap-2 text-xs text-muted-foreground bg-muted/40 border border-border px-3.5 py-1.5 rounded-full shadow-sm">
          <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
          <span className="font-medium text-foreground">Live Preview Active</span>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* LEFT COLUMN: Proposal Form Controls */}
        <div className="lg:col-span-7 space-y-6">
          <form onSubmit={handleSubmit} className="space-y-6">
            {/* Recipient & Sender */}
            <div className="surface p-6 space-y-4">
              <h2 className="font-semibold text-sm flex items-center gap-2">
                <UserCheck size={16} className="text-primary" />
                Recipient &amp; Sender Details
              </h2>

              <Field label="Lead" required>
                <LeadSearchSelect
                  value={lead}
                  onChange={setLead}
                  search={(search) => listLeads({ page: 1, perPage: 25, search }).then((r) => r.items)}
                />
              </Field>

              {openProposals.length > 0 && (
                <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 space-y-2.5">
                  <p className="text-xs text-foreground">
                    <span className="font-semibold">{lead?.name}</span> already has{' '}
                    {openProposals.length === 1 ? 'an open proposal' : `${openProposals.length} open proposals`}. To send updated
                    terms after negotiation, revise it instead. The revision goes out in the same email thread and is kept as a new version.
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {openProposals.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => navigate(`/proposals/${p.id}`)}
                        className="button-primary inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold"
                      >
                        <GitBranch size={12} /> Revise #{p.id} (v{p.current_version}, {p.status_label || p.status})
                      </button>
                    ))}
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-muted-foreground mb-1">
                      Or create a separate proposal. Say why <span className="text-destructive">*</span>
                    </label>
                    <input
                      value={separateReason}
                      onChange={(e) => setSeparateReason(e.target.value)}
                      placeholder="e.g. Separate project: mobile app for a different brand"
                      className="input h-9 text-sm w-full"
                    />
                  </div>
                </div>
              )}

              <Field label="Sender Email Account" required>
                {loadingSenders ? (
                  <div className="input text-muted-foreground text-sm">Loading sender accounts…</div>
                ) : senders.length === 0 ? (
                  <div className="text-sm text-destructive">
                    No sender accounts configured.{' '}
                    <a href="/senders" className="underline text-primary">
                      Add one
                    </a>
                    .
                  </div>
                ) : (
                  <select
                    value={effectiveSenderId}
                    onChange={(e) => setSenderId(e.target.value)}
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

              <div className="grid grid-cols-2 gap-4">
                <Field label="CC (optional)">
                  <input
                    value={cc}
                    onChange={(e) => setCc(e.target.value)}
                    placeholder="a@x.com, b@y.com"
                    className="input"
                  />
                </Field>
                <Field label="BCC (optional)">
                  <input
                    value={bcc}
                    onChange={(e) => setBcc(e.target.value)}
                    placeholder="c@z.com"
                    className="input"
                  />
                </Field>
              </div>
            </div>

            {/* Proposal Content Mode */}
            <div className="surface p-7 md:p-8 space-y-6 border border-border/80 rounded-xl shadow-sm">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <h2 className="font-semibold text-sm flex items-center gap-2">
                  <FileText size={16} className="text-primary" />
                  Proposal Content
                </h2>
                <div className="flex gap-1 p-1 bg-muted rounded-lg">
                  <ModeButton
                    active={mode === 'template'}
                    onClick={() => setMode('template')}
                    icon={<FileText size={13} />}
                    label="Select Template"
                  />
                  <ModeButton
                    active={mode === 'write'}
                    onClick={() => setMode('write')}
                    icon={<PenLine size={13} />}
                    label="Write Custom Email"
                  />
                </div>
              </div>

              <Field label="Proposal Number">
                <input
                  value={proposalNumber}
                  onChange={(e) => setProposalNumber(e.target.value)}
                  placeholder="PROP/023"
                  className="input font-mono"
                />
              </Field>

              {mode === 'template' ? (
                templates.length === 0 ? (
                  <p className="text-sm text-destructive">
                    No templates available.{' '}
                    <button
                      type="button"
                      onClick={() => setMode('write')}
                      className="underline text-primary font-medium"
                    >
                      Write custom email instead
                    </button>
                    .
                  </p>
                ) : (
                  <div className="space-y-5">
                    {/* 1. Proposal Template */}
                    <Field label="Proposal Template" required>
                      <select
                        value={templateId}
                        onChange={(e) => setTemplateId(e.target.value)}
                        className="input font-medium py-2.5 text-sm"
                      >
                        <option value={0}>-- Select a Template --</option>
                        {templates.some((t) => t.is_system) && (
                          <optgroup label="System Presets">
                            {templates
                              .filter((t) => t.is_system)
                              .map((t) => (
                                <option key={t.id} value={t.id}>
                                  {t.name} ({t.category || 'Preset'})
                                </option>
                              ))}
                          </optgroup>
                        )}
                        {templates.some((t) => !t.is_system) && (
                          <optgroup label="Custom Templates">
                            {templates
                              .filter((t) => !t.is_system)
                              .map((t) => (
                                <option key={t.id} value={t.id}>
                                  {t.name} ({t.category || 'Custom'})
                                </option>
                              ))}
                          </optgroup>
                        )}
                      </select>
                    </Field>

                    {selectedTemplate && (
                      <div className="p-3 bg-muted/40 rounded-lg text-xs space-y-1 border border-stone-300 dark:border-stone-700/60">
                        <div className="flex items-center justify-between">
                          <span className="font-semibold text-foreground">{selectedTemplate.name}</span>
                          <span className="text-[10px] text-muted-foreground bg-muted px-2 py-0.5 rounded">
                            {selectedTemplate.category || 'General'}
                          </span>
                        </div>
                        <p className="text-muted-foreground line-clamp-1">
                          <span className="font-medium text-foreground">Subject:</span>{' '}
                          {renderSubjectVariables(selectedTemplate.subject, lead, selectedSender)}
                        </p>
                      </div>
                    )}
                  </div>
                )
              ) : (
                <div className="space-y-4">
                  <Field label="Subject Line" required>
                    <input
                      value={subject}
                      onChange={(e) => setSubject(e.target.value)}
                      placeholder="e.g. Proposal for {company} - Modern Outreach Solutions"
                      className="input"
                    />
                  </Field>
                  <div className="h-[480px]">
                    <EmailEditor
                      value={bodyHtml}
                      onChange={setBodyHtml}
                      subject={subject}
                      placeholder="Write your proposal content. Use dynamic tags like {name}, {company}, {title}, {sender_name}…"
                    />
                  </div>
                </div>
              )}

              {/* Attachments */}
              <div className="pt-3 border-t border-border space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-medium text-muted-foreground flex items-center gap-1.5">
                    <Paperclip size={12} className="text-primary" /> Attachments (PDF, docs… max 15 MB)
                  </label>
                  <button
                    type="button"
                    onClick={() => fileRef.current?.click()}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border border-border text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
                  >
                <Paperclip size={12} /> Attach files
                  </button>
                  <input
                    ref={fileRef}
                    type="file"
                    multiple
                    className="hidden"
                    accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.png,.jpg,.jpeg,.zip,.txt,.csv"
                    onChange={(e) => {
                      addFiles(e.target.files)
                      e.target.value = ''
                    }}
                  />
                </div>
                <p className="text-[11px] text-muted-foreground">
                  Sent with the proposal email (optional).
                </p>
                {attachmentError && (
                  <p className="text-[11px] font-medium text-destructive">{attachmentError}</p>
                )}
                {attachments.length > 0 && (
                  <div className="flex flex-wrap gap-2 pt-1">
                    {attachments.map((f, i) => (
                      <span
                        key={i}
                        className="inline-flex items-center gap-1.5 text-xs px-2.5 py-1 rounded-full bg-muted text-foreground border border-border/60"
                      >
                        <Paperclip size={11} className="text-muted-foreground" />
                        {f.name} <span className="text-muted-foreground">({fmtSize(f.size)})</span>
                        <button
                          type="button"
                          onClick={() => {
                            setAttachments(attachments.filter((_, j) => j !== i))
                            setAttachmentError('')
                          }}
                          className="text-muted-foreground hover:text-destructive transition-colors ml-1"
                        >
                          <X size={12} />
                        </button>
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Scheduling */}
            <div className="surface p-6 space-y-4">
              <h2 className="font-semibold text-sm flex items-center gap-2">
                <Calendar size={16} className="text-primary" />
                Scheduling &amp; Reminders
              </h2>
              <div className="grid grid-cols-2 gap-4">
                <Field label="Proposal Deadline">
                  <input
                    type="datetime-local"
                    value={deadline}
                    onChange={(e) => setDeadline(e.target.value)}
                    className="input"
                  />
                </Field>
                <Field label="Auto-Reminder Date">
                  <input
                    type="datetime-local"
                    value={reminder}
                    onChange={(e) => setReminder(e.target.value)}
                    className="input"
                  />
                </Field>
              </div>
            </div>

            {/* Submit buttons */}
            <div className="flex gap-3 pt-2">
              <button
                type="submit"
                disabled={createProposal.isPending}
                className="button-primary rounded-lg px-7 py-2.5 text-sm font-semibold transition-all shadow-md disabled:opacity-60 flex items-center gap-2"
              >
                {createProposal.isPending ? (
                  <>
                    <span className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                    Sending Proposal…
                  </>
                ) : (
                  <>
                    <Sparkles size={15} /> Create &amp; Send Proposal
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() => navigate('/proposals')}
                className="border border-border text-foreground rounded-lg px-6 py-2.5 text-sm font-medium hover:bg-muted transition-colors"
              >
                Cancel
              </button>
            </div>
          </form>
        </div>

        {/* RIGHT COLUMN: STICKY DYNAMIC LIVE PROPOSAL PREVIEW COMPONENT */}
        <div className="lg:col-span-5 sticky top-6 space-y-4">
          <LiveProposalPreview
            lead={lead}
            sender={selectedSender}
            rawSubject={rawSubject}
            rawBodyHtml={rawBodyHtml}
            cc={cc}
            bcc={bcc}
            attachments={attachments}
            deadline={deadline}
            reminder={reminder}
            mode={mode}
            templateId={templateId}
          />
        </div>
      </div>

    </div>
  )
}

function ModeButton({
  active,
  onClick,
  icon,
  label,
}: {
  active: boolean
  onClick: () => void
  icon: React.ReactNode
  label: string
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-all ${
        active
          ? 'bg-card text-foreground shadow-sm'
          : 'text-muted-foreground hover:text-foreground'
      }`}
    >
      {icon}
      {label}
    </button>
  )
}

function Field({
  label,
  required,
  children,
}: {
  label: string
  required?: boolean
  children: React.ReactNode
}) {
  return (
    <div className="flex-1">
      <label className="block text-xs font-medium text-muted-foreground mb-1">
        {label} {required && <span className="text-destructive">*</span>}
      </label>
      {children}
    </div>
  )
}
