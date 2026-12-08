import { useState, useEffect, useRef, useMemo } from 'react'
import { useParams, Link } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import {
  ArrowLeft, CheckCircle2, Circle, Send, MessageSquarePlus, CalendarClock,
  Mail, FilePlus2, RefreshCw, BellRing, Receipt, Rocket, History,
  ArrowRightLeft, User as UserIcon, Eye, X, Paperclip, Download, MessagesSquare, Plus, Sparkles,
  FileText, GitBranch, Undo2, Layers
} from 'lucide-react'
import toast from 'react-hot-toast'
import api, { proposalErrorMessage, PROPOSAL_INTEGRATION_NOTICE } from '../api/proposals'
import { useAuthStore } from '../store/auth'
import type { ProposalActivityType, Assignee, ProposalStatus, InvoiceStatus, ThreadMessage, ProposalVersion } from '../types'
import type { NativeProposal as Proposal, NativeProposalActivity as ProposalActivity, NativeProposalStatus as ProposalStatusDef } from '../api/proposals'
import ProposalApprovalBanner from '../components/ProposalApprovalBanner'
import LiveProposalPDFEditor from '../components/LiveProposalPDFEditor'
import ProposalRevisionPanel from '../components/ProposalRevisionPanel'
import ProposalVersionsList from '../components/ProposalVersionsList'
import { statusChip, statusLabel, isOpenStatus } from '../lib/proposalStatus'
import { canStartRevision, isRevisionDraft, hasVersions, versionLabel } from '../lib/proposalVersions'
import { formatDateTime, formatDate } from '../utils/date'
import { openProposalPdf, proposalCompany } from '../lib/proposalDetails'
import { parsePdfData, commercialTotal } from '../lib/dealProposal'

const INVOICE_STEPS: InvoiceStatus[] = ['pending', 'generated', 'sent', 'completed']
const INVOICE_LABELS: Record<InvoiceStatus, string> = {
  pending: 'Pending',
  generated: 'Invoice Generated',
  sent: 'Invoice Sent',
  completed: 'Completed',
}
const ASSIGN_STATUSES: ProposalStatus[] = ['signed']

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const parseEmails = (raw: string) => raw.split(/[,;\s]+/).map((e) => e.trim()).filter(Boolean)

const MAX_ATTACH_BYTES = 15 * 1024 * 1024
const fmtSize = (b: number) => (b >= 1024 * 1024 ? `${(b / 1024 / 1024).toFixed(1)} MB` : `${Math.ceil(b / 1024)} KB`)

/** Date-only values (a proposal sent outside Scoutr) are stored as midnight UTC — no time to show. */
const fmtDay = (d?: string) =>
  d ? formatDate(d, { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' }) : '—'
const money = (symbol: string | undefined, n: number | undefined) =>
  `${symbol || '₹'} ${new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 }).format(Number(n) || 0)}`

const fmt = (d?: string) =>
  d ? formatDateTime(d, { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—'

const toLocalInput = (iso?: string) => {
  if (!iso) return ''
  const d = new Date(iso)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`
}

const ACTIVITY_META: Record<ProposalActivityType, { icon: React.ElementType; label: string; color: string }> = {
  created:          { icon: FilePlus2,         label: 'Proposal created',     color: 'text-primary' },
  approval_requested:{ icon: Sparkles,         label: 'Approval requested',   color: 'text-amber-500' },
  approved:         { icon: CheckCircle2,      label: 'Authority approved',   color: 'text-emerald-500' },
  approval_rejected:{ icon: X,                 label: 'Revisions requested',  color: 'text-red-500' },
  proposal_sent:    { icon: Send,              label: 'Proposal emailed',     color: 'text-primary' },
  follow_up_email:  { icon: Mail,              label: 'Follow-up email',      color: 'text-primary' },
  client_response:  { icon: MessageSquarePlus, label: 'Client response',      color: 'text-accent-strong' },
  status_change:    { icon: RefreshCw,         label: 'Status updated',       color: 'text-foreground' },
  schedule_updated: { icon: CalendarClock,     label: 'Schedule updated',     color: 'text-foreground' },
  handover:         { icon: ArrowRightLeft,    label: 'Handover',             color: 'text-accent-strong' },
  invoice_update:   { icon: Receipt,           label: 'Invoice updated',      color: 'text-accent-strong' },
  project_assigned: { icon: Rocket,            label: 'Project kickoff',      color: 'text-accent-strong' },
  reminder_fired:   { icon: BellRing,          label: 'Reminder sent',        color: 'text-muted-foreground' },
  revision_started: { icon: GitBranch,         label: 'Revision started',     color: 'text-amber-500' },
  revision_discarded:{ icon: Undo2,            label: 'Revision discarded',   color: 'text-muted-foreground' },
}

// Activities that belong to a specific version — shown with a "v2" chip
const VERSIONED_ACTIVITIES: ProposalActivityType[] = ['proposal_sent', 'revision_started', 'revision_discarded', 'approval_requested']

type PanelKey = 'response' | 'followup' | null

interface EmailView {
  title: string
  meta: string[]
  html: string
}

export default function ProposalDetail() {
  const { id } = useParams()

  const qc = useQueryClient()
  const { user } = useAuthStore()

  const [leftTab, setLeftTab] = useState<'activity' | 'thread' | 'versions'>('activity')

  const { data: proposal, isLoading, error: proposalError } = useQuery<Proposal>({
    queryKey: ['proposal', id],
    queryFn: () => api.get(`/proposals/${id}`).then((r) => r.data),
  })
  const { data: activities = [], error: activitiesError } = useQuery<ProposalActivity[]>({
    queryKey: ['proposal-activities', id],
    queryFn: () => api.get(`/proposals/${id}/activities`).then((r) => r.data),
  })
  // Live Gmail conversation — only fetched when the Thread tab is open
  const { data: thread = [], isLoading: threadLoading, error: threadError } = useQuery<ThreadMessage[]>({
    queryKey: ['proposal-thread', id],
    queryFn: () => api.get(`/proposals/${id}/thread`).then((r) => r.data),
    enabled: leftTab === 'thread' && !!proposal?.gmail_thread_id,
    staleTime: 30000,
  })
  // Version history — also used to show each version's email from the activity timeline
  const { data: versions = [], isLoading: versionsLoading, error: versionsError } = useQuery<ProposalVersion[]>({
    queryKey: ['proposal-versions', id],
    queryFn: () => api.get(`/proposals/${id}/versions`).then((r) => r.data),
    enabled: !!proposal && proposal.proposal_type !== 'manually_added',
  })
  // Any active user with proposal access can be handed a proposal
  const { data: allUsers = [] } = useQuery<Assignee[]>({
    queryKey: ['assignees', 'all'],
    queryFn: () => api.get('/proposals/assignees').then((r) => r.data),
  })
  const { data: pmUsers = [] } = useQuery<Assignee[]>({
    queryKey: ['assignees', 'project_manager'],
    queryFn: () => api.get('/proposals/assignees?role=project_manager').then((r) => r.data),
  })
  // Configurable statuses — system + team-defined
  const { data: statuses = [] } = useQuery<ProposalStatusDef[]>({
    queryKey: ['proposal-statuses'],
    queryFn: () => api.get('/proposals/statuses').then((r) => r.data),
  })

  // ── Form state ──────────────────────────────────────────────────────────────
  const [panel, setPanel] = useState<PanelKey>(null)
  const [openMsgs, setOpenMsgs] = useState<Record<string, boolean>>({})
  const [respText, setRespText] = useState('')
  const [respStatus, setRespStatus] = useState('')
  const [fuSubject, setFuSubject] = useState('')
  const [fuBody, setFuBody] = useState('')
  const [fuCc, setFuCc] = useState('')
  const [fuFiles, setFuFiles] = useState<File[]>([])
  const [fuAttachPdf, setFuAttachPdf] = useState(false)
  const [fuAttachmentError, setFuAttachmentError] = useState('')
  const fuFileRef = useRef<HTMLInputElement>(null)
  const [schedDeadline, setSchedDeadline] = useState('')
  const [schedReminder, setSchedReminder] = useState('')
  const [newStatus, setNewStatus] = useState<ProposalStatus>('sent')
  const [addingStatus, setAddingStatus] = useState(false)
  const [newStatusName, setNewStatusName] = useState('')
  const [accountsAssignee, setAccountsAssignee] = useState('')
  const [handoverTo, setHandoverTo] = useState('')
  const [pmAssignee, setPmAssignee] = useState('')
  const [emailView, setEmailView] = useState<EmailView | null>(null)
  const [sigViewModal, setSigViewModal] = useState<{ signatureUrl?: string; stampUrl?: string; approver?: string } | null>(null)
  const [livePdfOpen, setLivePdfOpen] = useState(false)

  useEffect(() => {
    if (proposal) {
      setNewStatus(proposal.status)
      setAccountsAssignee(proposal.assigned_accounts_user ?? '')
      setHandoverTo(proposal.assigned_accounts_user ?? '')
      setPmAssignee(proposal.project_manager ?? '')
      setSchedDeadline(toLocalInput(proposal.deadline))
      setSchedReminder(toLocalInput(proposal.reminder_date))
      if (!fuSubject) setFuSubject(`Re: ${proposal.subject}`)
    }
  }, [proposal])

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ['proposal', id] })
    qc.invalidateQueries({ queryKey: ['proposal-activities', id] })
    qc.invalidateQueries({ queryKey: ['proposal-versions', id] })
    qc.invalidateQueries({ queryKey: ['proposal-thread', id] })
    qc.invalidateQueries({ queryKey: ['proposals'] })
  }

  const onErr = (err: any) => {
    if (err?.response?.status === 413) {
      const msg = 'The total attachment size exceeds the 15 MB limit. Please remove some files or upload smaller attachments.'
      setFuAttachmentError(msg)
      toast.error(msg)
    } else {
      toast.error(err?.response?.data?.detail || 'Action failed')
    }
  }

  // ── Mutations ───────────────────────────────────────────────────────────────
  const respondMutation = useMutation({
    mutationFn: () => api.post(`/proposals/${id}/responses`, {
      description: respText,
      status: respStatus || undefined,
    }),
    onSuccess: () => { invalidate(); toast.success('Response logged'); setRespText(''); setRespStatus(''); setPanel(null) },
    onError: onErr,
  })

  const followUpMutation = useMutation({
    mutationFn: () => {
      const fd = new FormData()
      fd.append('payload', JSON.stringify({
        subject: fuSubject,
        body_html: `<div>${fuBody.replace(/\n/g, '<br/>')}</div>`,
        cc_emails: parseEmails(fuCc),
        bcc_emails: [],
        attach_proposal_pdf: fuAttachPdf,
      }))
      fuFiles.forEach((f) => fd.append('files', f))
      return api.post(`/proposals/${id}/follow-up`, fd)
    },
    onSuccess: () => {
      invalidate()
      qc.invalidateQueries({ queryKey: ['proposal-thread', id] })
      toast.success('Follow-up sent')
      setFuBody(''); setFuFiles([]); setFuAttachPdf(false); setPanel(null)
    },
    onError: onErr,
  })

  const addFuFiles = (list: FileList | null) => {
    if (!list) return
    const next = [...fuFiles, ...Array.from(list)]
    if (next.reduce((s, f) => s + f.size, 0) > MAX_ATTACH_BYTES) { 
      const msg = 'The total attachment size exceeds the 15 MB limit. Please remove some files or upload smaller attachments.'
      setFuAttachmentError(msg)
      toast.error(msg)
      return 
    }
    setFuAttachmentError('')
    setFuFiles(next)
  }

  const downloadAttachment = async (messageId: string, attachmentId: string, filename: string, mime: string) => {
    try {
      const res = await api.get(
        `/proposals/${id}/thread/${messageId}/attachments/${attachmentId}?filename=${encodeURIComponent(filename)}&mime=${encodeURIComponent(mime)}`,
        { responseType: 'blob' },
      )
      const url = URL.createObjectURL(res.data)
      const a = document.createElement('a')
      a.href = url; a.download = filename; a.click()
      URL.revokeObjectURL(url)
    } catch {
      toast.error('Could not download the attachment')
    }
  }

  const scheduleMutation = useMutation({
    mutationFn: () => api.patch(`/proposals/${id}/schedule`, {
      deadline: schedDeadline ? new Date(schedDeadline).toISOString() : undefined,
      reminder_date: schedReminder ? new Date(schedReminder).toISOString() : undefined,
    }),
    onSuccess: () => { invalidate(); toast.success('Schedule updated — reminder re-armed') },
    onError: onErr,
  })

  const statusMutation = useMutation({
    mutationFn: (payload: { status: ProposalStatus; assigned_accounts_user?: string }) =>
      api.patch(`/proposals/${id}/status`, payload),
    onSuccess: () => { invalidate(); toast.success('Updated') },
    onError: onErr,
  })

  const invoiceMutation = useMutation({
    mutationFn: (invoice_status: InvoiceStatus) => api.patch(`/proposals/${id}/invoice`, { invoice_status }),
    onSuccess: () => { invalidate(); toast.success('Invoice status updated') },
    onError: onErr,
  })

  const addStatusMutation = useMutation({
    mutationFn: (name: string) => api.post('/proposals/statuses', { name }),
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: ['proposal-statuses'] })
      setNewStatus(res.data.slug)  // select the status they just created
      setNewStatusName('')
      setAddingStatus(false)
      toast.success(`Status “${res.data.name}” added`)
    },
    onError: onErr,
  })

  const deleteStatusMutation = useMutation({
    mutationFn: (statusId: string | number) => api.delete(`/proposals/statuses/${statusId}`),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['proposal-statuses'] }); toast.success('Status removed') },
    onError: onErr,
  })

  const handoverMutation = useMutation({
    mutationFn: () => api.patch(`/proposals/${id}/handover`, { assignee: handoverTo }),
    onSuccess: () => { invalidate(); toast.success('Proposal handed over') },
    onError: onErr,
  })

  const reviseMutation = useMutation({
    mutationFn: () => api.post(`/proposals/${id}/revise`),
    onSuccess: () => {
      invalidate()
      toast.success('Revision started — the PDF is unlocked for edits')
      setLivePdfOpen(true)
    },
    onError: onErr,
  })

  const downloadVersionPdf = async (v: ProposalVersion) => {
    try {
      const res = await api.get(`/proposals/${id}/versions/${v.version_number}/pdf`, { responseType: 'blob' })
      const url = URL.createObjectURL(res.data)
      const a = document.createElement('a')
      a.href = url; a.download = v.pdf_filename || `proposal_v${v.version_number}.pdf`; a.click()
      URL.revokeObjectURL(url)
    } catch {
      toast.error('Could not download the proposal PDF')
    }
  }

  const pmMutation = useMutation({
    mutationFn: () => api.patch(`/proposals/${id}/project`, { project_manager: pmAssignee }),
    onSuccess: () => { invalidate(); toast.success('Project manager assigned') },
    onError: onErr,
  })

    const [attachmentPreviewURL, setAttachmentPreviewURL] = useState('')
    const previewAttachment = proposal?.saved_attachments?.find((f) => f.toLowerCase().endsWith('.pdf'))
    useEffect(() => {
      setAttachmentPreviewURL('')
      if (!proposal || !previewAttachment) return
      let disposed = false
      let objectURL = ''
      const controller = new AbortController()
      api.get<Blob>(`/proposals/${proposal.id}/saved-attachments/${encodeURIComponent(previewAttachment)}`, {
        responseType: 'blob', signal: controller.signal,
      }).then(({ data }) => {
        if (disposed) return
        objectURL = URL.createObjectURL(data)
        setAttachmentPreviewURL(objectURL)
      }).catch(() => {
        if (!disposed) toast.error('Could not load the saved proposal PDF from S3')
      })
      return () => {
        disposed = true
        controller.abort()
        if (objectURL) URL.revokeObjectURL(objectURL)
      }
    }, [proposal?.id, previewAttachment])

  const pdfInitialData = useMemo(() => {
    if (!proposal) return undefined;
    const saved = (() => {
      if (!proposal.pdf_data_json) return null;
      if (typeof proposal.pdf_data_json === 'object') return proposal.pdf_data_json;
      try { return JSON.parse(proposal.pdf_data_json); } catch { return null; }
    })();

    // Auto-detect attached PDF document from saved_attachments
    const attachedPdfUrl = attachmentPreviewURL;

    // Cover label for the preview; the backend stamps the real one at send time
    const version_label = versionLabel(
      proposal.current_version,
      proposal.current_version_sent && proposal.sent_at ? new Date(proposal.sent_at) : new Date(),
    );

    if (saved) {
      return {
        ...saved,
        proposal_number: proposal.proposal_number || saved.proposal_number || '',
        version_label,
        signatureUrl: proposal.signature_url || saved.signatureUrl || saved.signature_url || '',
        stampUrl: proposal.stamp_url || saved.stampUrl || saved.stamp_url || '',
        signature_url: proposal.signature_url || saved.signatureUrl || saved.signature_url || '',
        stamp_url: proposal.stamp_url || saved.stampUrl || saved.stamp_url || '',
        pdfFileUrl: attachedPdfUrl || saved.pdfFileUrl || '',
      };
    }

    return {
      proposal_for: proposal.lead_name || 'Company Name',
      client_contact_person: proposal.lead_name || 'Mr. Contact Person',
      client_name: proposal.lead_name || 'Company Name',
      proposal_number: proposal.proposal_number || '',
      date: new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }),
      signatureUrl: proposal.signature_url || '',
      stampUrl: proposal.stamp_url || '',
      signature_url: proposal.signature_url || '',
      stamp_url: proposal.stamp_url || '',
      pdfFileUrl: attachedPdfUrl || '',
      version_label,
    };
  }, [proposal, attachmentPreviewURL]);

  if (isLoading) return <div className="py-16 text-center text-sm text-muted-foreground">Loading…</div>
  if (proposalError) return <div role="alert" className="py-16 text-center text-sm text-destructive">{proposalErrorMessage(proposalError)}</div>
  if (!proposal) return <div className="py-16 text-center text-sm text-muted-foreground">Proposal not found.</div>

  const isManuallyAdded = proposal.proposal_type === 'manually_added'
  const manualCommercials = isManuallyAdded ? parsePdfData(proposal.pdf_data_json)?.commercial_and_timeline : undefined
  // Once a version is emailed its SOW PDF is locked (it must match what the client
  // received); changes after negotiation go into a new revision.
  const isSentToClient = proposal.current_version_sent
  const showRevise = canStartRevision(proposal)
  const draftVersion = versions.find((v) => v.version_number === proposal.current_version && !v.sent_at)
  const versionByNumber = (n?: string) => versions.find((v) => String(v.version_number) === n)
  const isAdmin = user?.role === 'admin'
  const isAssignedAccounts = user?.username === proposal.assigned_accounts_user
  const invoiceActive = ASSIGN_STATUSES.includes(proposal.status)
  const canManageInvoice = invoiceActive && (isAssignedAccounts || isAdmin)
  const currentInvoiceIdx = INVOICE_STEPS.indexOf(proposal.invoice_status)
  const invoiceComplete = proposal.invoice_status === 'completed'
  const overdue = proposal.deadline && new Date(proposal.deadline) < new Date() && isOpenStatus(proposal.status)

  // No-op guards (mirror the backend): buttons disabled unless something changed
  const statusUnchanged =
    newStatus === proposal.status &&
    (!ASSIGN_STATUSES.includes(newStatus) || accountsAssignee === (proposal.assigned_accounts_user ?? ''))
  const scheduleUnchanged =
    schedDeadline === toLocalInput(proposal.deadline) && schedReminder === toLocalInput(proposal.reminder_date)
  // The creator is the implicit handler until someone else takes over
  const effectiveHandler = proposal.assigned_accounts_user || proposal.created_by
  const handoverUnchanged = !handoverTo || handoverTo === effectiveHandler

  const handleFollowUp = () => {
    if (!fuSubject.trim() || !fuBody.trim()) { toast.error('Subject and message are required'); return }
    const bad = parseEmails(fuCc).find((e) => !EMAIL_RE.test(e))
    if (bad) { toast.error(`Invalid email: ${bad}`); return }
    followUpMutation.mutate()
  }

  const handleSchedule = () => {
    if (schedDeadline && schedReminder && new Date(schedReminder) > new Date(schedDeadline)) {
      toast.error('Reminder must be on or before the deadline'); return
    }
    scheduleMutation.mutate()
  }

  const handledByName = proposal.project_status === 'kickoff'
    ? proposal.project_manager_name || proposal.project_manager
    : proposal.assigned_accounts_user_name || proposal.assigned_accounts_user

  const openProposalEmail = () => setEmailView({
    title: 'Proposal Email',
    meta: [
      `From: ${proposal.sender_name} <${proposal.sender_email}>`,
      `To: ${proposal.lead_name} <${proposal.lead_email}>`,
      ...(proposal.cc_emails ? [`CC: ${proposal.cc_emails}`] : []),
      `Subject: ${proposal.subject}`,
    ],
    html: proposal.body_html,
  })

  const openVersionEmail = (v: ProposalVersion) => setEmailView({
    title: `Proposal Email — v${v.version_number}`,
    meta: [
      `From: ${proposal.sender_name} <${proposal.sender_email}>`,
      `To: ${proposal.lead_name} <${proposal.lead_email}>`,
      `Subject: ${v.subject}`,
      ...(v.attachment_names.length ? [`Attachments: ${v.attachment_names.join(', ')}`] : []),
    ],
    html: v.body_html,
  })

  const openSentEmail = (a: ProposalActivity) => {
    const v = versionByNumber(a.new_value)
    if (v) openVersionEmail(v)
    else openProposalEmail()
  }

  const handleRevise = () => {
    if (window.confirm(`Start revision v${proposal.current_version + 1}? The PDF unlocks for edits and needs authority approval again before it is sent in the same email thread.`)) {
      reviseMutation.mutate()
    }
  }

  const openFollowUpEmail = (a: ProposalActivity) => setEmailView({
    title: 'Follow-up Email',
    meta: [
      `From: ${proposal.sender_name} <${proposal.sender_email}>`,
      `To: ${proposal.lead_name} <${proposal.lead_email}>`,
      ...(a.description ? [a.description] : []),
    ],
    html: a.email_html || '',
  })

  return (
    <div className="max-w-6xl mx-auto">
      <p role="status" className="surface p-3 mb-4 text-sm text-muted-foreground">{PROPOSAL_INTEGRATION_NOTICE}</p>
      {activitiesError && <p role="alert" className="surface p-3 mb-4 text-sm text-destructive">Activity history could not be loaded: {proposalErrorMessage(activitiesError)}</p>}
      {versionsError && <p role="alert" className="surface p-3 mb-4 text-sm text-destructive">Versions could not be loaded: {proposalErrorMessage(versionsError)}</p>}
      <div className="flex items-center justify-between mb-4">
        <Link to="/proposals" className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft size={15} /> Back to Proposals
        </Link>
      </div>

      {/* Authority Approval Banner */}
      <ProposalApprovalBanner
        proposal={proposal}
        onSuccess={() => invalidate()}
        onOpenLiveEditor={() => setLivePdfOpen(true)}
      />

      {/* Header */}
      <div className="flex items-start justify-between mb-4 flex-wrap gap-3">
        <div>
          {/* Added proposals: the client company from the PDF, same as the Proposals list */}
          <h1 className="text-2xl font-bold">{isManuallyAdded ? proposalCompany(proposal) : proposal.lead_name}</h1>
          <p className="text-sm text-muted-foreground">
            {isManuallyAdded && proposalCompany(proposal) !== proposal.lead_name
              ? [proposal.lead_name, proposal.lead_email].filter(Boolean).join(' · ')
              : proposal.lead_email}
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          {/* Only show SOW PDF viewer for system-created proposals */}
          {!isManuallyAdded && (
            <button
              type="button"
              onClick={() => setLivePdfOpen(true)}
              className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-bold bg-orange-500/15 text-orange-400 border border-orange-500/40 hover:bg-orange-500/25 transition-all shadow-sm active:scale-95 cursor-pointer"
              title={isSentToClient ? 'View the proposal PDF sent to the client' : 'Edit & Customize Proposal SOW, Commercials & PDF'}
            >
              <FileText size={14} className="text-orange-500" />
              <span>{isSentToClient ? 'View SOW PDF' : 'Customize SOW PDF'}</span>
            </button>
          )}
          {showRevise && (
            <button
              type="button"
              onClick={handleRevise}
              disabled={reviseMutation.isPending}
              className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-bold border border-border text-foreground hover:bg-muted transition-all disabled:opacity-50"
              title="Client asked for changes? Create the next version — it is sent as a reply in the same email thread"
            >
              <GitBranch size={14} className="text-primary" />
              <span>{reviseMutation.isPending ? 'Starting…' : 'Revise proposal'}</span>
            </button>
          )}
          {!isManuallyAdded && hasVersions(proposal) && (
            <span className="text-xs px-2.5 py-1 rounded-full font-bold chip-primary" title={`${proposal.version_count} version(s) sent to the client`}>
              v{proposal.current_version}
            </span>
          )}

          {isManuallyAdded ? (
            <span className="text-xs px-2.5 py-1 rounded-full font-medium bg-blue-500/15 text-blue-400">
              Added
            </span>
          ) : (
            <span className={`text-xs px-2.5 py-1 rounded-full font-medium ${statusChip(proposal.status)}`}>
              {statusLabel(proposal.status, proposal.status_label)}
            </span>
          )}
          {!isManuallyAdded && invoiceActive && (
            <span className="text-xs px-2.5 py-1 rounded-full font-medium bg-muted text-muted-foreground">
              Invoice: {INVOICE_LABELS[proposal.invoice_status]}
            </span>
          )}
          {!isManuallyAdded && proposal.project_status === 'kickoff' && (
            <span className="text-xs px-2.5 py-1 rounded-full font-medium chip-accent">Project Kickoff</span>
          )}
          {!isManuallyAdded && overdue && (
            <span className="text-xs px-2.5 py-1 rounded-full font-medium chip-destructive">Deadline passed</span>
          )}
        </div>
      </div>

      {isRevisionDraft(proposal) && (
        <ProposalRevisionPanel
          proposal={proposal}
          draftVersion={draftVersion}
          onOpenEditor={() => setLivePdfOpen(true)}
          onChanged={invalidate}
        />
      )}

      {/* Key facts strip — simplified for manually-added proposals */}
      {isManuallyAdded ? (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-4">
          <Stat icon={FileText} label="Proposal No." value={proposal.proposal_number || '—'} />
          <Stat icon={Send} label="Proposal Sent Date" value={fmtDay(proposal.sent_at)} />
          <Stat icon={CalendarClock} label="Added to System" value={fmt(proposal.created)} />
        </div>
      ) : (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-4">
          <Stat icon={Send} label="Sent" value={fmt(proposal.sent_at)} />
          <Stat icon={CalendarClock} label="Response deadline" value={fmt(proposal.deadline)} highlight={!!overdue} />
          <Stat icon={BellRing} label="Follow-up reminder" value={`${fmt(proposal.reminder_date)}${proposal.reminder_sent ? ' · fired' : ''}`} />
          <Stat icon={UserIcon} label="Handled by" value={handledByName || proposal.created_by_name || proposal.created_by} />
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* ── Left: activity ── */}
        <div className="lg:col-span-2">
          <div className="surface p-5">
            <div className="flex items-center justify-between mb-4 flex-wrap gap-2">
              {/* For manually-added proposals, only show Activity tab */}
              <div className="flex p-1 bg-muted rounded-lg">
                <button
                  onClick={() => setLeftTab('activity')}
                  className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-all ${leftTab === 'activity' ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'}`}
                >
                  <History size={13} /> Activity
                </button>
                {!isManuallyAdded && (
                  <button
                    onClick={() => setLeftTab('thread')}
                    className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-all ${leftTab === 'thread' ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'}`}
                  >
                    <MessagesSquare size={13} /> Email Thread
                  </button>
                )}
                {!isManuallyAdded && (
                  <button
                    onClick={() => setLeftTab('versions')}
                    className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-all ${leftTab === 'versions' ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'}`}
                  >
                    <Layers size={13} /> Versions{proposal.version_count > 0 ? ` (${proposal.version_count})` : ''}
                  </button>
                )}
              </div>
              {/* Log response and Follow-up only for system-created proposals */}
              {!isManuallyAdded && (
                <div className="flex gap-2">
                  <button
                    onClick={() => setPanel(panel === 'response' ? null : 'response')}
                    className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${panel === 'response' ? 'bg-primary/10 border-primary/30 text-primary' : 'border-border text-muted-foreground hover:text-foreground'}`}
                  >
                    <MessageSquarePlus size={12} /> Log response
                  </button>
                  <button
                    onClick={() => setPanel(panel === 'followup' ? null : 'followup')}
                    className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${panel === 'followup' ? 'bg-primary/10 border-primary/30 text-primary' : 'border-border text-muted-foreground hover:text-foreground'}`}
                  >
                    <Mail size={12} /> Follow-up email
                  </button>
                </div>
              )}
            </div>

            {/* Log response panel */}
            {panel === 'response' && (
              <div className="mb-5 p-4 rounded-lg border border-border bg-muted/30 space-y-3">
                <textarea
                  autoFocus
                  value={respText}
                  onChange={(e) => setRespText(e.target.value)}
                  placeholder="What did the client say? (call, meeting, email received, WhatsApp…)"
                  rows={3}
                  className="input w-full text-sm resize-y"
                />
                <div className="flex items-center justify-between gap-3 flex-wrap">
                  <select value={respStatus} onChange={(e) => setRespStatus(e.target.value)} className="input h-9 text-sm w-auto">
                    <option value="">Keep current status</option>
                    {statuses
                      // Signed must go through the status control so an assignee is picked
                      .filter((s) => !ASSIGN_STATUSES.includes(s.slug) && s.slug !== 'draft' && s.slug !== proposal.status)
                      .map((s) => (
                        <option key={s.slug} value={s.slug}>Move to {s.name}</option>
                      ))}
                  </select>
                  <button
                    onClick={() => respText.trim() ? respondMutation.mutate() : toast.error('Write what the client said first')}
                    disabled={respondMutation.isPending}
                    className="button-primary px-4 py-2 rounded-lg text-sm font-medium disabled:opacity-60"
                  >
                    {respondMutation.isPending ? 'Saving…' : 'Log response'}
                  </button>
                </div>
              </div>
            )}

            {/* Follow-up panel */}
            {panel === 'followup' && (
              <div className="mb-5 p-4 rounded-lg border border-border bg-muted/30 space-y-3">
                <p className="text-xs text-muted-foreground">
                  Sends to <span className="font-medium text-foreground">{proposal.lead_email}</span> from{' '}
                  <span className="font-medium text-foreground">{proposal.sender_email}</span> — recorded below for everyone.
                </p>
                <input 
                  value={fuSubject} 
                  readOnly 
                  disabled 
                  className="input h-9 text-sm w-full bg-muted text-muted-foreground cursor-not-allowed" 
                  title="Subject cannot be changed to maintain the email thread" 
                />
                <textarea
                  value={fuBody}
                  onChange={(e) => setFuBody(e.target.value)}
                  placeholder="Your follow-up message…"
                  rows={5}
                  className="input w-full text-sm resize-y"
                />
                {fuAttachmentError && (
                  <p className="text-[11px] font-medium text-destructive">{fuAttachmentError}</p>
                )}
                {fuFiles.length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {fuFiles.map((f, i) => (
                      <span key={i} className="inline-flex items-center gap-1.5 text-xs px-2.5 py-1 rounded-full bg-muted text-foreground">
                        <Paperclip size={11} className="text-muted-foreground" />
                        {f.name} <span className="text-muted-foreground">({fmtSize(f.size)})</span>
                        <button type="button" onClick={() => {
                          setFuFiles(fuFiles.filter((_, j) => j !== i))
                          setFuAttachmentError('')
                        }} className="text-muted-foreground hover:text-destructive">
                          <X size={12} />
                        </button>
                      </span>
                    ))}
                  </div>
                )}
                <div className="flex items-center gap-3">
                  <input value={fuCc} onChange={(e) => setFuCc(e.target.value)} placeholder="CC (optional)" className="input h-9 text-sm flex-1" />
                  <button
                    type="button"
                    onClick={() => fuFileRef.current?.click()}
                    className="shrink-0 flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm font-medium border border-border text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
                    title="Attach files (max 15 MB)"
                  >
                    <Paperclip size={13} /> Attach
                  </button>
                  <input
                    ref={fuFileRef}
                    type="file"
                    multiple
                    className="hidden"
                    accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.png,.jpg,.jpeg,.zip,.txt,.csv"
                    onChange={(e) => { addFuFiles(e.target.files); e.target.value = '' }}
                  />
                  <button
                    onClick={handleFollowUp}
                    disabled={followUpMutation.isPending}
                    className="button-primary px-4 py-2 rounded-lg text-sm font-medium flex items-center gap-2 disabled:opacity-60"
                  >
                    <Send size={13} /> {followUpMutation.isPending ? 'Sending…' : 'Send'}
                  </button>
                </div>
                <label className="flex items-center gap-2 text-xs text-foreground cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={fuAttachPdf}
                    onChange={(e) => setFuAttachPdf(e.target.checked)}
                    className="h-3.5 w-3.5 accent-primary"
                  />
                  Attach Proposal PDF
                  <span className="text-muted-foreground">(latest Scope of Work, generated at send)</span>
                </label>
                <p className="text-[11px] text-muted-foreground">
                  Sent as a reply in the original email thread, so the client sees one conversation.
                </p>
              </div>
            )}

            {/* Timeline */}
            {leftTab === 'activity' && (activities.length === 0 ? (
              <p className="text-sm text-muted-foreground py-4 text-center">No activity yet.</p>
            ) : (
              <ol className="relative border-l border-border ml-2 space-y-5">
                {activities.map((a) => {
                  const meta = ACTIVITY_META[a.type] || { icon: FilePlus2, label: a.type || 'Activity', color: 'text-primary' }
                  const Icon = meta.icon
                  return (
                    <li key={a.id} className="ml-5">
                      <span className="absolute -left-[11px] flex h-[22px] w-[22px] items-center justify-center rounded-full bg-card border border-border">
                        <Icon size={11} className={meta.color} />
                      </span>
                      <div className="flex items-baseline justify-between gap-2 flex-wrap">
                        <span className="text-sm font-semibold">
                          {meta.label}
                          {VERSIONED_ACTIVITIES.includes(a.type) && Number(a.new_value) > 1 && (
                            <span className="ml-1.5 text-[10px] font-extrabold px-1.5 py-0.5 rounded chip-primary align-middle">v{a.new_value}</span>
                          )}
                          {(a.type === 'status_change' || a.type === 'invoice_update') && a.old_value && a.new_value && (
                            <span className="font-normal text-muted-foreground"> — <span className="capitalize">{a.old_value}</span> → <span className="capitalize font-medium text-foreground">{a.new_value}</span></span>
                          )}
                        </span>
                        <span className="text-[11px] text-muted-foreground whitespace-nowrap">{fmt(a.created)}</span>
                      </div>
                      {a.description && (
                        <p className="text-sm text-muted-foreground mt-0.5 whitespace-pre-wrap">{a.description}</p>
                      )}
                      <div className="flex items-center gap-3 mt-0.5">
                        <p className="text-[11px] text-muted-foreground/70">{a.actor_name || 'System'}</p>
                        {a.type === 'proposal_sent' && (
                          <button onClick={() => openSentEmail(a)} className="flex items-center gap-1 text-[11px] text-primary hover:underline font-medium">
                            <Eye size={11} /> View email
                          </button>
                        )}
                        {a.type === 'approved' && (
                          <button onClick={openProposalEmail} className="flex items-center gap-1 text-[11px] text-primary hover:underline font-medium">
                            <Eye size={11} /> View email
                          </button>
                        )}
                        {a.type === 'approved' && proposal.signature_url && (
                          <button
                            onClick={() => setSigViewModal({
                              signatureUrl: proposal.signature_url,
                              approver: proposal.approver_name || proposal.approver_username || a.actor_name || 'Authority',
                            })}
                            className="flex items-center gap-1 text-[11px] text-emerald-500 hover:underline font-semibold"
                          >
                            <Sparkles size={11} /> View Signature
                          </button>
                        )}
                        {a.type === 'follow_up_email' && a.email_html && (
                          <button onClick={() => openFollowUpEmail(a)} className="flex items-center gap-1 text-[11px] text-primary hover:underline font-medium">
                            <Eye size={11} /> View email
                          </button>
                        )}
                        {a.type === 'client_response' && a.new_value && (
                          <button onClick={() => {
                            setLeftTab('thread')
                            setOpenMsgs((prev) => ({ ...prev, [a.new_value!]: true }))
                          }} className="flex items-center gap-1 text-[11px] text-primary hover:underline font-medium">
                            <Eye size={11} /> View email
                          </button>
                        )}
                      </div>
                    </li>
                  )
                })}
              </ol>
            ))}

            {leftTab === 'versions' && (
              <ProposalVersionsList
                versions={versions}
                isLoading={versionsLoading}
                onDownloadPdf={downloadVersionPdf}
                onViewEmail={openVersionEmail}
              />
            )}

            {/* Live Gmail conversation */}
            {leftTab === 'thread' && (
              !proposal.gmail_thread_id ? (
                <div className="py-10 text-center">
                  <MessagesSquare size={28} className="mx-auto text-muted-foreground/40 mb-2" />
                  <p className="text-sm text-muted-foreground">
                    No Gmail thread linked — this proposal was sent before conversation tracking was enabled.
                  </p>
                </div>
              ) : threadLoading ? (
                <p className="text-sm text-muted-foreground py-10 text-center">Loading conversation from Gmail…</p>
              ) : threadError ? (
                <p className="text-sm text-destructive py-10 text-center">
                  Could not load the Gmail thread. The Activity tab still has the full local history.
                </p>
              ) : thread.length === 0 ? (
                <p className="text-sm text-muted-foreground py-10 text-center">No messages in the thread yet.</p>
              ) : (
                <div>
                  {/* Thread header */}
                  <div className="flex items-center justify-between gap-3 mb-3">
                    <div className="min-w-0">
                      <h3 className="text-sm font-bold truncate">{thread[0]?.subject || proposal.subject}</h3>
                      <p className="text-[11px] text-muted-foreground">
                        {thread.length} message{thread.length === 1 ? '' : 's'} · live from Gmail
                      </p>
                    </div>
                    <button
                      onClick={() => qc.invalidateQueries({ queryKey: ['proposal-thread', id] })}
                      className="shrink-0 p-2 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
                      title="Refresh conversation"
                    >
                      <RefreshCw size={14} />
                    </button>
                  </div>

                  {/* Conversation — Gmail-style collapsible messages */}
                  <div className="rounded-xl border border-border divide-y divide-border overflow-hidden bg-card">
                    {thread.map((m, i) => (
                      <ThreadMessageItem
                        key={m.gmail_id}
                        m={m}
                        isOpen={openMsgs[m.gmail_id] ?? i === thread.length - 1}
                        onToggle={() =>
                          setOpenMsgs((prev) => ({
                            ...prev,
                            [m.gmail_id]: !(prev[m.gmail_id] ?? i === thread.length - 1),
                          }))
                        }
                        onDownload={downloadAttachment}
                      />
                    ))}
                  </div>
                </div>
              )
            )}
          </div>
        </div>

        {/* ── Right: manage — hidden for manually-added proposals ── */}
        <div className="space-y-4">
          {isManuallyAdded ? (
            // Manually-added proposals: show only a simple info card
            <div className="surface p-5 space-y-3">
              <h2 className="text-sm font-bold text-foreground">Proposal Info</h2>
              <div className="space-y-2 text-sm">
                <div className="flex justify-between gap-3">
                  <span className="text-muted-foreground text-xs">Proposal No.</span>
                  <span className="font-medium text-xs">{proposal.proposal_number || '—'}</span>
                </div>
                <div className="flex justify-between gap-3">
                  <span className="text-muted-foreground text-xs">Company</span>
                  <span className="font-medium text-xs text-right">{proposalCompany(proposal)}</span>
                </div>
                <div className="flex justify-between gap-3">
                  <span className="text-muted-foreground text-xs">Contact</span>
                  <span className="font-medium text-xs text-right">{proposal.lead_name}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground text-xs">Email</span>
                  <span className="font-medium text-xs">{proposal.lead_email}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground text-xs">Proposal Sent Date</span>
                  <span className="font-medium text-xs">{fmtDay(proposal.sent_at)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground text-xs">Added to System</span>
                  <span className="font-medium text-xs">{fmt(proposal.created)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground text-xs">Added By</span>
                  <span className="font-medium text-xs">{proposal.created_by_name || proposal.created_by}</span>
                </div>
                {proposal.deal_id && (
                  <div className="flex justify-between gap-3">
                    <span className="text-muted-foreground text-xs">Pipeline Deal</span>
                    <Link to={`/pipeline/${proposal.deal_id}`} className="font-medium text-xs text-primary hover:underline">
                      Open deal
                    </Link>
                  </div>
                )}
              </div>
              {manualCommercials && (
                <div className="pt-3 border-t border-border space-y-2 text-sm">
                  <p className="text-xs font-semibold text-muted-foreground">Commercial Details</p>
                  <div className="flex justify-between gap-3">
                    <span className="text-muted-foreground text-xs">One-time ({manualCommercials.one_time_pricing?.items?.length || 0} items)</span>
                    <span className="font-medium text-xs">{money(manualCommercials.currency_symbol, manualCommercials.one_time_pricing?.total_payable)}</span>
                  </div>
                  <div className="flex justify-between gap-3">
                    <span className="text-muted-foreground text-xs">Subscription ({manualCommercials.monthly_pricing?.items?.length || 0} items)</span>
                    <span className="font-medium text-xs">{money(manualCommercials.currency_symbol, manualCommercials.monthly_pricing?.total_payable)}</span>
                  </div>
                  {manualCommercials.project_duration && (
                    <div className="flex justify-between gap-3">
                      <span className="text-muted-foreground text-xs">Project duration</span>
                      <span className="font-medium text-xs">{manualCommercials.project_duration}</span>
                    </div>
                  )}
                  <div className="flex justify-between gap-3">
                    <span className="text-muted-foreground text-xs">Total payable</span>
                    <span className="font-bold text-xs text-emerald-400">{money(manualCommercials.currency_symbol, commercialTotal(manualCommercials))}</span>
                  </div>
                </div>
              )}
              {proposal.saved_attachments && proposal.saved_attachments.length > 0 && (
                <div className="pt-3 border-t border-border">
                  <p className="text-xs font-semibold text-muted-foreground mb-2 flex items-center gap-1">
                    <Paperclip size={11} /> Attachment
                  </p>
                  {proposal.saved_attachments.map((filename) => {
                    return (
                      <button
                        key={filename}
                        onClick={() => openProposalPdf(`/proposals/${proposal.id}/saved-attachments/${encodeURIComponent(filename)}`, true)}
                        className="flex items-center gap-1.5 text-xs text-primary hover:underline font-medium"
                      >
                        <Download size={12} />
                        {filename}
                      </button>
                    )
                  })}
                </div>
              )}
            </div>
          ) : (
          <>
          {/* Status + handover */}
          <div className="surface p-5">
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-sm font-bold">Status</h2>
              <button
                onClick={() => setAddingStatus((v) => !v)}
                className="flex items-center gap-1 text-[11px] font-semibold text-primary hover:underline"
              >
                <Plus size={11} /> Add status
              </button>
            </div>

            {/* Create a new custom status */}
            {addingStatus && (
              <div className="mb-3 p-3 rounded-lg border border-border bg-muted/30">
                <div className="flex gap-2">
                  <input
                    autoFocus
                    value={newStatusName}
                    onChange={(e) => setNewStatusName(e.target.value)}
                    onKeyDown={(e) => { if (e.key === 'Enter' && newStatusName.trim()) addStatusMutation.mutate(newStatusName.trim()) }}
                    placeholder="e.g. Negotiating"
                    maxLength={40}
                    className="input h-8 text-sm flex-1"
                  />
                  <button
                    onClick={() => addStatusMutation.mutate(newStatusName.trim())}
                    disabled={!newStatusName.trim() || addStatusMutation.isPending}
                    className="button-primary px-3 py-1.5 rounded-lg text-xs font-semibold disabled:opacity-50"
                  >
                    Add
                  </button>
                </div>
                {/* Remove custom statuses */}
                {statuses.some((s) => !s.is_system) && (
                  <div className="flex flex-wrap gap-1.5 mt-2.5">
                    {statuses.filter((s) => !s.is_system).map((s) => (
                      <span key={s.id} className={`inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-full ${statusChip(s.slug)}`}>
                        {s.name}
                        <button
                          onClick={() => deleteStatusMutation.mutate(s.id)}
                          className="hover:text-destructive"
                          title="Remove this status"
                        >
                          <X size={10} />
                        </button>
                      </span>
                    ))}
                  </div>
                )}
              </div>
            )}

            <div className="flex gap-2">
              <select value={newStatus} onChange={(e) => setNewStatus(e.target.value)} className="input h-9 text-sm flex-1">
                {statuses
                  .filter((s) => s.slug !== 'draft' || proposal.status === 'draft')
                  .map((s) => (
                    <option key={s.slug} value={s.slug}>{s.name}</option>
                  ))}
              </select>
              <button
                onClick={() => statusMutation.mutate({
                  status: newStatus,
                  assigned_accounts_user: ASSIGN_STATUSES.includes(newStatus) ? accountsAssignee : undefined,
                })}
                disabled={statusMutation.isPending || statusUnchanged || (ASSIGN_STATUSES.includes(newStatus) && !accountsAssignee)}
                className="button-primary px-4 py-2 rounded-lg text-sm font-medium disabled:opacity-50"
              >
                Update
              </button>
            </div>
            {ASSIGN_STATUSES.includes(newStatus) && newStatus !== proposal.status && (
              <div className="mt-3">
                <label className="block text-xs font-medium text-muted-foreground mb-1">
                  Hand to (for invoicing) <span className="text-destructive">*</span>
                </label>
                <select value={accountsAssignee} onChange={(e) => setAccountsAssignee(e.target.value)} className="input h-9 text-sm w-full">
                  <option value="">Select team member…</option>
                  {allUsers.map((u) => (
                    <option key={u.username} value={u.username}>{u.name}</option>
                  ))}
                </select>
              </div>
            )}

            {/* Handover: hand the proposal to any team member, at any status */}
            <div className="mt-4 pt-4 border-t border-border">
              <label className="text-xs font-medium text-muted-foreground mb-1 flex items-center gap-1.5">
                <ArrowRightLeft size={12} /> Handover proposal to
              </label>
              <div className="flex gap-2">
                <select value={handoverTo} onChange={(e) => setHandoverTo(e.target.value)} className="input h-9 text-sm flex-1">
                  <option value="">Select team member…</option>
                  {allUsers.map((u) => (
                    <option key={u.username} value={u.username}>{u.name}</option>
                  ))}
                </select>
                <button
                  onClick={() => handoverMutation.mutate()}
                  disabled={handoverMutation.isPending || handoverUnchanged}
                  className="px-3 py-2 rounded-lg text-sm font-medium border border-border hover:bg-muted disabled:opacity-50 transition-colors"
                >
                  Handover
                </button>
              </div>
              <p className="text-[11px] text-muted-foreground mt-1.5">
                The handler owns follow-ups and reminders{invoiceActive ? ', and the invoice' : ''}. Currently:{' '}
                <span className="font-medium text-foreground">{handledByName || proposal.created_by_name || proposal.created_by}</span>
              </p>
            </div>
          </div>

          {/* Schedule */}
          <div className="surface p-5">
            <h2 className="text-sm font-bold mb-1 flex items-center gap-2">
              <CalendarClock size={15} className="text-primary" /> Deadline & reminder
            </h2>
            <p className="text-xs text-muted-foreground mb-3">
              Client delayed? Extending re-opens an expired proposal and re-arms the reminder.
            </p>
            <label className="block text-xs font-medium text-muted-foreground mb-1">Response deadline</label>
            <input type="datetime-local" value={schedDeadline} onChange={(e) => setSchedDeadline(e.target.value)} className="input h-9 text-sm w-full mb-2" />
            <label className="block text-xs font-medium text-muted-foreground mb-1">Follow-up reminder</label>
            <input type="datetime-local" value={schedReminder} onChange={(e) => setSchedReminder(e.target.value)} className="input h-9 text-sm w-full mb-3" />
            <button
              onClick={handleSchedule}
              disabled={scheduleMutation.isPending || scheduleUnchanged}
              className="button-primary w-full py-2 rounded-lg text-sm font-medium disabled:opacity-50"
            >
              {scheduleMutation.isPending ? 'Saving…' : 'Update schedule'}
            </button>
          </div>

          {/* Invoice */}
          {invoiceActive && (
            <div className="surface p-5">
              <h2 className="text-sm font-bold mb-3 flex items-center gap-2">
                <Receipt size={15} className="text-primary" /> Invoice
              </h2>
              {/* Progress bar */}
              <div className="w-full h-1.5 bg-muted rounded-full mb-4 overflow-hidden">
                <div
                  className="h-full bg-primary rounded-full transition-all duration-500"
                  style={{ width: `${(currentInvoiceIdx / (INVOICE_STEPS.length - 1)) * 100}%` }}
                />
              </div>
              <div className="space-y-1.5">
                {INVOICE_STEPS.map((step, i) => {
                  const done = i <= currentInvoiceIdx
                  const isNext = i === currentInvoiceIdx + 1
                  const clickable = canManageInvoice && isNext
                  return (
                    <button
                      key={step}
                      onClick={() => clickable && invoiceMutation.mutate(step)}
                      disabled={!clickable || invoiceMutation.isPending}
                      className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium text-left transition-all ${
                        done
                          ? 'bg-primary/10 text-primary'
                          : clickable
                            ? 'border border-dashed border-primary/50 text-primary hover:bg-primary/10 hover:border-primary cursor-pointer'
                            : 'text-muted-foreground/60 cursor-default'
                      }`}
                    >
                      {done ? <CheckCircle2 size={15} /> : <Circle size={15} className={clickable ? 'animate-pulse' : ''} />}
                      <span className="flex-1">{INVOICE_LABELS[step]}</span>
                      {clickable && <span className="text-[10px] font-bold uppercase tracking-wide">Mark done →</span>}
                    </button>
                  )
                })}
              </div>
              {invoiceComplete ? (
                <p className="text-xs text-accent-strong font-medium mt-3">Invoice completed.</p>
              ) : !canManageInvoice ? (
                <p className="text-xs text-muted-foreground mt-3">
                  Managed by {proposal.assigned_accounts_user_name || proposal.assigned_accounts_user}.
                </p>
              ) : null}
            </div>
          )}

          {/* Project kickoff */}
          {invoiceComplete && (
            <div className="surface p-5">
              <h2 className="text-sm font-bold mb-3 flex items-center gap-2">
                <Rocket size={15} className="text-primary" /> Project kickoff
              </h2>
              {proposal.project_status === 'kickoff' ? (
                <p className="text-sm">
                  Assigned to <span className="font-medium">{proposal.project_manager_name || proposal.project_manager}</span>
                </p>
              ) : (
                <div className="flex gap-2">
                  <select value={pmAssignee} onChange={(e) => setPmAssignee(e.target.value)} className="input h-9 text-sm flex-1">
                    <option value="">Select manager…</option>
                    {pmUsers.map((u) => (
                      <option key={u.username} value={u.username}>{u.name}</option>
                    ))}
                  </select>
                  <button
                    onClick={() => pmMutation.mutate()}
                    disabled={pmMutation.isPending || !pmAssignee}
                    className="button-primary px-3 py-2 rounded-lg text-sm font-medium disabled:opacity-50"
                  >
                    Kickoff
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Proposal email */}
          <div className="surface p-5">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h2 className="text-sm font-bold flex items-center gap-2">
                  <Mail size={15} className="text-primary" /> Proposal Email
                </h2>
                <p className="text-xs text-muted-foreground truncate mt-1" title={proposal.subject}>{proposal.subject}</p>
              </div>
              <button
                onClick={openProposalEmail}
                className="shrink-0 flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border border-border text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
              >
                <Eye size={12} /> View
              </button>
            </div>
          </div>
          </>
          )} {/* end isManuallyAdded else */}
        </div>
      </div>

      {/* Email popup */}
      {emailView && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 modal-backdrop" onClick={() => setEmailView(null)}>
          <div
            className="bg-card w-full max-w-2xl rounded-xl border border-border shadow-2xl flex flex-col max-h-[85vh] overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-border flex items-center justify-between bg-muted/30 shrink-0">
              <h3 className="font-bold text-sm flex items-center gap-2">
                <Mail size={15} className="text-primary" /> {emailView.title}
              </h3>
              <button onClick={() => setEmailView(null)} className="p-1 text-muted-foreground hover:text-foreground hover:bg-muted rounded transition-colors">
                <X size={15} />
              </button>
            </div>
            <div className="px-5 py-3 border-b border-border space-y-0.5 shrink-0">
              {emailView.meta.map((line, i) => (
                <p key={i} className="text-xs text-muted-foreground truncate" title={line}>{line}</p>
              ))}
            </div>
            <div className="p-5 overflow-y-auto">
              <div className="prose-sm max-w-none" dangerouslySetInnerHTML={{ __html: emailView.html }} />
            </div>
          </div>
        </div>
      )}

      {/* Digital Signature View Modal */}
      {sigViewModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4 animate-in fade-in duration-200">
          <div className="bg-[#292524] text-[#F5F5F4] border border-[#44403C] rounded-2xl p-6 max-w-md w-full shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-[#44403C] pb-3">
              <h3 className="font-bold text-sm text-[#F5F5F4] flex items-center gap-2">
                <Sparkles className="text-emerald-500" size={18} />
                <span>Authority Digital Signature</span>
              </h3>
              <button
                type="button"
                onClick={() => setSigViewModal(null)}
                className="p-1 rounded-lg text-stone-400 hover:text-stone-200 hover:bg-stone-800 transition-colors"
              >
                <X size={18} />
              </button>
            </div>

            <div className="space-y-3">
              <p className="text-xs text-stone-400">
                Approved &amp; Signed off by: <strong className="text-[#F5F5F4]">{sigViewModal.approver}</strong>
              </p>

              {sigViewModal.signatureUrl ? (
                <div className="p-4 bg-white border border-stone-300 rounded-xl flex flex-col items-center justify-center gap-2 shadow-inner">
                  <span className="text-[10px] uppercase tracking-wider font-bold text-stone-500">Digital Signature</span>
                  <img src={sigViewModal.signatureUrl} alt="Authority Signature" className="max-h-32 object-contain py-1" />
                </div>
              ) : (
                <div className="p-3 bg-[#1C1917] border border-[#44403C] rounded-xl text-xs text-stone-400 text-center">
                  No signature image attached
                </div>
              )}
            </div>

            <div className="flex justify-end pt-2 border-t border-[#44403C]">
              <button
                type="button"
                onClick={() => setSigViewModal(null)}
                className="px-4 py-1.5 text-xs font-semibold bg-[#1C1917] hover:bg-stone-800 border border-[#44403C] text-stone-200 rounded-xl transition-colors"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Live Proposal PDF Editor Customizer */}
      <LiveProposalPDFEditor
        nativeProposalRoutes
        isOpen={livePdfOpen}
        onClose={() => setLivePdfOpen(false)}
        proposalId={proposal.id}
        initialData={pdfInitialData}
        readOnly={isSentToClient}
        numberLocked={!!proposal.sent_at}
        onSave={async (pdfData: any) => {
          try {
            await api.patch(`/proposals/${proposal.id}/pdf-data`, {
              pdf_data_json: JSON.stringify(pdfData),
              signature_url: pdfData.signature_url || pdfData.signatureUrl,
              stamp_url: pdfData.stamp_url || pdfData.stampUrl,
            });
            invalidate();
            toast.success('Document customization & proposal updated');
          } catch (err: any) {
            toast.error(err?.response?.data?.detail || 'Failed to save document customizer');
          }
        }}
      />
    </div>
  )
}

function Stat({ icon: Icon, label, value, highlight }: { icon: React.ElementType; label: string; value: string; highlight?: boolean }) {
  return (
    <div className="surface px-4 py-3">
      <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground font-medium mb-0.5">
        <Icon size={12} /> {label}
      </div>
      <div className={`text-sm font-semibold truncate ${highlight ? 'text-destructive' : ''}`}>{value}</div>
    </div>
  )
}

// ── Email thread rendering ─────────────────────────────────────────────────────

const nameOf = (sender: string) => (sender.split('<')[0].trim().replace(/"/g, '') || sender)
const emailOf = (sender: string) => sender.match(/<([^>]+)>/)?.[1] ?? sender
const initialsOf = (sender: string) => {
  const parts = nameOf(sender).split(/\s+/).filter(Boolean)
  return ((parts[0]?.[0] ?? '?') + (parts[1]?.[0] ?? '')).toUpperCase()
}
const snippetOf = (m: ThreadMessage) => {
  const t = m.body_text || m.body_html.replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ')
  return t.replace(/\s+/g, ' ').trim().slice(0, 120)
}

function ThreadMessageItem({
  m, isOpen, onToggle, onDownload,
}: {
  m: ThreadMessage
  isOpen: boolean
  onToggle: () => void
  onDownload: (messageId: string, attachmentId: string, filename: string, mime: string) => void
}) {
  const iframeRef = useRef<HTMLIFrameElement>(null)
  const [height, setHeight] = useState(140)

  // Wrap the email HTML with sane typography; sandbox (no allow-scripts) keeps
  // untrusted client HTML inert while allow-same-origin lets us measure height.
  const srcDoc = `<html><head><style>
    body{font-family:ui-sans-serif,system-ui,-apple-system,sans-serif;font-size:13px;line-height:1.55;color:#333;margin:14px;word-break:break-word}
    img{max-width:100%;height:auto} a{color:#B45309} blockquote{border-left:3px solid #ddd;margin:8px 0;padding-left:10px;color:#666}
  </style></head><body>${m.body_html}</body></html>`

  return (
    <div className={m.is_outbound ? '' : 'bg-accent/20'}>
      {/* Header row — click to collapse/expand */}
      <button onClick={onToggle} className="w-full flex items-start gap-3 px-4 py-3 text-left hover:bg-muted/40 transition-colors">
        <span className={`shrink-0 w-8 h-8 rounded-full flex items-center justify-center text-[11px] font-bold ${
          m.is_outbound ? 'bg-primary text-primary-foreground' : 'bg-accent text-accent-foreground border border-border'
        }`}>
          {initialsOf(m.sender)}
        </span>
        <span className="flex-1 min-w-0">
          <span className="flex items-baseline justify-between gap-2">
            <span className="text-sm font-semibold truncate">
              {nameOf(m.sender)}
              {m.is_outbound && (
                <span className="ml-2 text-[9px] font-extrabold uppercase tracking-wider chip-primary px-1.5 py-0.5 rounded align-middle">You</span>
              )}
            </span>
            <span className="text-[11px] text-muted-foreground whitespace-nowrap shrink-0">{m.date ? fmt(m.date) : ''}</span>
          </span>
          {isOpen ? (
            <span className="block text-[11px] text-muted-foreground truncate">
              {emailOf(m.sender)}{m.to ? ` → ${m.to}` : ''}
            </span>
          ) : (
            <span className="block text-xs text-muted-foreground truncate mt-0.5">
              {snippetOf(m) || '(no content)'}
              {m.attachments.length > 0 && <Paperclip size={11} className="inline ml-1.5 align-text-bottom" />}
            </span>
          )}
        </span>
      </button>

      {/* Body */}
      {isOpen && (
        <div className="px-4 pb-4 ml-11">
          {m.body_html ? (
            <iframe
              ref={iframeRef}
              sandbox="allow-same-origin"
              srcDoc={srcDoc}
              title={`message-${m.gmail_id}`}
              className="w-full rounded-lg border border-border bg-white"
              style={{ height }}
              onLoad={() => {
                const doc = iframeRef.current?.contentDocument
                if (doc?.body) setHeight(Math.min(doc.body.scrollHeight + 28, 520))
              }}
            />
          ) : (
            <p className="text-sm whitespace-pre-wrap rounded-lg border border-border bg-background p-3">
              {m.body_text || '(no content)'}
            </p>
          )}
          {m.attachments.length > 0 && (
            <div className="flex flex-wrap gap-2 mt-2.5">
              {m.attachments.map((att) => (
                <button
                  key={att.attachment_id}
                  onClick={() => onDownload(m.gmail_id, att.attachment_id, att.filename, att.mime_type)}
                  className="inline-flex items-center gap-1.5 text-xs px-2.5 py-1.5 rounded-lg border border-border bg-background text-foreground hover:border-primary/50 hover:text-primary transition-colors"
                >
                  <Download size={12} />
                  <span className="font-medium">{att.filename}</span>
                  <span className="text-muted-foreground">({fmtSize(att.size)})</span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
