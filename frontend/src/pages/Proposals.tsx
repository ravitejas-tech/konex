import { useState, useEffect } from 'react'
import { useQuery, useMutation, useQueryClient, keepPreviousData } from '@tanstack/react-query'
import { Link, useNavigate } from 'react-router-dom'
import {
  Plus, Search, FileSignature, ChevronLeft, ChevronRight,
  LayoutGrid, List, CalendarClock, Receipt, Rocket, X, GripVertical,
  FileText, ArrowRight, Info, HelpCircle,
} from 'lucide-react'
import toast from 'react-hot-toast'
import api, { proposalErrorMessage, PROPOSAL_INTEGRATION_NOTICE } from '../api/proposals'
import { useAuthStore } from '../store/auth'
import type { ProposalStatus, InvoiceStatus, Assignee } from '../types'
import type { NativeProposal as Proposal, NativeProposalStatus as ProposalStatusDef, NativeProposalList as ProposalListResponse } from '../api/proposals'
import { statusChip, statusLabel, isOpenStatus } from '../lib/proposalStatus'
import { hasVersions } from '../lib/proposalVersions'
import { formatDate } from '../utils/date'
import HoverTooltip from '../components/HoverTooltip'
import { sentOrCreated, proposalDueDate, proposalPdfPath, openProposalPdf, proposalCompany } from '../lib/proposalDetails'

const INVOICE_LABELS: Record<InvoiceStatus, string> = {
  pending: 'Invoice pending',
  generated: 'Invoice generated',
  sent: 'Invoice sent',
  completed: 'Invoice done',
}

// Nicer board headings for the built-in statuses; custom ones use their own name.
const BOARD_LABELS: Record<string, string> = { sent: 'Awaiting Response' }

const ASSIGN_STATUSES: ProposalStatus[] = ['signed']
const PAGE_SIZE = 25

const fmtDate = (d?: string) =>
  d ? formatDate(d, { month: 'short', day: 'numeric' }) : '—'
const fmtDateFull = (d?: string) =>
  d ? formatDate(d, { year: 'numeric', month: 'short', day: 'numeric' }) : '—'

const isOverdue = (p: Proposal) => !!p.deadline && new Date(p.deadline) < new Date() && isOpenStatus(p.status)

const handledBy = (p: Proposal) =>
  p.project_status === 'kickoff'
    ? p.project_manager_name || p.project_manager
    : p.assigned_accounts_user
      ? p.assigned_accounts_user_name || p.assigned_accounts_user
      : null

const OUTSIDE_PROPOSAL_STEPS = [
  { label: 'Open the deal in the Pipeline', tip: 'Find the deal on the board, or add it with the + in a column header' },
  { label: 'Move it to Proposal Sent', tip: 'Drag its card into Proposal Sent, or click the stage on the deal page' },
  { label: 'Upload the SOW PDF', tip: 'Choose "Already sent to the client" — commercials are read from the PDF' },
]
// Per-browser convenience only — the note shows again wherever storage is empty or blocked
const OUTSIDE_NOTE_KEY = 'proposals.outsideNoteHidden'

// ── Main Proposals page ───────────────────────────────────────────────────────

type ProposalTab = 'sent' | 'details'

export default function Proposals() {
  const navigate = useNavigate()
  const qc = useQueryClient()
  const { user } = useAuthStore()
  const [view, setView] = useState<'board' | 'table'>('table')
  const [showOutsideNote, setShowOutsideNote] = useState(() => {
    try { return localStorage.getItem(OUTSIDE_NOTE_KEY) !== '1' } catch { return true }
  })
  // Fades out before it is removed
  const [noteLeaving, setNoteLeaving] = useState(false)
  const hideOutsideNote = () => {
    setNoteLeaving(true)
    setTimeout(() => setShowOutsideNote(false), 200)
    try { localStorage.setItem(OUTSIDE_NOTE_KEY, '1') } catch { /* storage blocked — hidden until reload */ }
  }
  const [search, setSearch] = useState('')
  const [debounced, setDebounced] = useState('')
  const [statusFilter, setStatusFilter] = useState<ProposalStatus | 'all'>('all')
  const [assignedToMe, setAssignedToMe] = useState(false)
  const [page, setPage] = useState(1)
  const [activeTab, setActiveTab] = useState<ProposalTab>('sent')

  // Drag & drop
  const [dragId, setDragId] = useState<string | number | null>(null)
  const [overCol, setOverCol] = useState<ProposalStatus | null>(null)
  const [assignModal, setAssignModal] = useState<{ proposal: Proposal; status: ProposalStatus } | null>(null)
  const [assignTo, setAssignTo] = useState('')

  useEffect(() => {
    const t = setTimeout(() => { setDebounced(search.trim()); setPage(1) }, 300)
    return () => clearTimeout(t)
  }, [search])
  useEffect(() => { setPage(1) }, [statusFilter, assignedToMe, view, activeTab])

  // Proposal Details lists every proposal (sent through Scoutr and added manually), table only
  const proposalType = activeTab === 'sent' ? 'system_created' : undefined
  const showBoard = view === 'board' && activeTab === 'sent'

  const { data, isLoading, error } = useQuery<ProposalListResponse>({
    queryKey: ['proposals', { showBoard, page, debounced, statusFilter, assignedToMe, activeTab }],
    queryFn: () => {
      const params = new URLSearchParams()
      if (showBoard) {
        params.set('page', '1'); params.set('limit', '500')
      } else {
        params.set('page', String(page)); params.set('limit', String(PAGE_SIZE))
        if (statusFilter !== 'all') params.set('status', statusFilter)
      }
      if (debounced) params.set('search', debounced)
      if (assignedToMe) params.set('assigned_to_me', 'true')
      if (proposalType) params.set('proposal_type', proposalType)
      return api.get(`/proposals/?${params}`).then((r) => r.data)
    },
    placeholderData: keepPreviousData,
  })

  const { data: allUsers = [] } = useQuery<Assignee[]>({
    queryKey: ['assignees', 'all'],
    queryFn: () => api.get('/proposals/assignees').then((r) => r.data),
    enabled: !!assignModal,
  })

  // Board columns and the status filter follow the configured statuses
  const { data: statuses = [] } = useQuery<ProposalStatusDef[]>({
    queryKey: ['proposal-statuses'],
    queryFn: () => api.get('/proposals/statuses').then((r) => r.data),
  })

  const moveMutation = useMutation({
    mutationFn: ({ id, status, assignee }: { id: string | number; status: ProposalStatus; assignee?: string }) =>
      api.patch(`/proposals/${id}/status`, { status, assigned_accounts_user: assignee }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['proposals'] })
      toast.success('Proposal moved')
      setAssignModal(null)
    },
    onError: (err: any) => toast.error(err?.response?.data?.detail || 'Move failed'),
  })

  const proposals: Proposal[] = data?.items ?? []
  const total = data?.total ?? 0
  const pages = data?.pages ?? 1
  const isAccounts = user?.role === 'accounts'
  const hasFilters = !!debounced || statusFilter !== 'all' || assignedToMe

  const handleDrop = (targetStatus: ProposalStatus) => {
    setOverCol(null)
    const p = proposals.find((x) => x.id === dragId)
    setDragId(null)
    if (!p || p.status === targetStatus) return
    if (targetStatus === 'draft') { toast.error('A sent proposal cannot go back to draft'); return }
    if (ASSIGN_STATUSES.includes(targetStatus) && !p.assigned_accounts_user) {
      setAssignTo('')
      setAssignModal({ proposal: p, status: targetStatus })
      return
    }
    moveMutation.mutate({ id: p.id, status: targetStatus })
  }

  return (
    <div>
      <p role="status" className="surface p-3 mb-4 text-sm text-muted-foreground">{PROPOSAL_INTEGRATION_NOTICE}</p>
      {error && <p role="alert" className="surface p-3 mb-4 text-sm text-destructive">{proposalErrorMessage(error)}</p>}
      {/* Header */}
      <div className="flex items-center justify-between mb-5 flex-wrap gap-3">
        <div>
          <h1 className="text-2xl font-bold">Proposals</h1>
          <p className="text-sm text-muted-foreground mt-0.5">{total} total</p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          {activeTab === 'sent' && (
          <div className="flex p-1 bg-muted rounded-lg">
            <button
              onClick={() => setView('table')}
              className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-all ${view === 'table' ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'}`}
            >
              <List size={13} /> Table
            </button>
            <button
              onClick={() => setView('board')}
              className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-all ${view === 'board' ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'}`}
            >
              <LayoutGrid size={13} /> Board
            </button>
          </div>
          )}
          {/* The note is hidden — its steps stay one hover away. CSS-only so the popover stays open
              while the pointer moves into it (its link is clickable); focus opens it on touch / keyboard. */}
          {!showOutsideNote && (
            <div className="relative group/help">
              <button
                type="button"
                className="flex h-9 w-9 items-center justify-center rounded-lg border border-border text-muted-foreground transition-all duration-200 hover:border-primary hover:text-primary focus:outline-none focus-visible:ring-1 focus-visible:ring-primary group-focus-within/help:border-primary group-focus-within/help:text-primary"
                aria-label="How to add a proposal that was already sent"
              >
                <HelpCircle size={16} />
              </button>
              <div className="invisible absolute right-0 top-full z-50 pt-2 opacity-0 translate-y-1 transition-all duration-200 group-hover/help:visible group-hover/help:opacity-100 group-hover/help:translate-y-0 group-focus-within/help:visible group-focus-within/help:opacity-100 group-focus-within/help:translate-y-0">
                <div className="w-80 rounded-lg border border-border bg-card p-3 text-xs shadow-xl">
                  <p className="font-semibold text-foreground">Adding a proposal that was already sent?</p>
                  <ol className="mt-2 space-y-2">
                    {OUTSIDE_PROPOSAL_STEPS.map((step, i) => (
                      <li key={step.label} className="flex gap-2">
                        <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-[color-mix(in_srgb,var(--primary)_15%,transparent)] text-[9px] font-bold text-primary">
                          {i + 1}
                        </span>
                        <div>
                          <div className="font-medium text-foreground">{step.label}</div>
                          <div className="text-[11px] text-muted-foreground">{step.tip}</div>
                        </div>
                      </li>
                    ))}
                  </ol>
                  <p className="mt-2 text-[11px] text-muted-foreground">It then appears here automatically, linked to the deal.</p>
                  <Link
                    to="/pipeline"
                    className="group/open mt-3 flex w-fit items-center gap-1.5 rounded-md border border-border px-3 py-1.5 font-semibold text-foreground transition-all duration-200 hover:border-primary hover:text-primary"
                  >
                    Open Pipeline <ArrowRight size={13} className="transition-transform duration-200 group-hover/open:translate-x-0.5" />
                  </Link>
                </div>
              </div>
            </div>
          )}
          {/* Proposal Details lists what was sent; new proposals start from the Proposals Sent tab */}
          {activeTab === 'sent' && (
            <button
              onClick={() => navigate('/proposals/new')}
              className="button-primary flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition-colors"
            >
              <Plus size={15} />
              Create Proposal
            </button>
          )}
        </div>
      </div>

      {/* Proposals sent outside Scoutr are recorded on their deal, so they stay linked to the pipeline */}
      {showOutsideNote && (
        <div
          className={`mb-5 flex items-start gap-3 rounded-lg border border-border bg-muted/30 px-4 py-3 transition-all duration-200 animate-fade-in hover:border-[color-mix(in_srgb,var(--primary)_35%,transparent)] ${
            noteLeaving ? 'opacity-0 -translate-y-1' : ''
          }`}
        >
          <Info size={16} className="mt-0.5 shrink-0 text-muted-foreground" />
          <div className="flex-1 min-w-0 space-y-1.5 text-xs text-muted-foreground">
            <p className="font-semibold text-foreground">Adding a proposal that was already sent?</p>
            <ol className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
              {OUTSIDE_PROPOSAL_STEPS.map((step, i) => {
                const chip = (
                  <>
                    <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-[color-mix(in_srgb,var(--primary)_15%,transparent)] text-[9px] font-bold text-primary transition-colors group-hover/step:bg-primary group-hover/step:text-primary-foreground">
                      {i + 1}
                    </span>
                    <span className="text-foreground">{step.label}</span>
                  </>
                )
                const chipClass = 'group/step flex items-center gap-2 rounded-full border border-transparent px-2 py-0.5 transition-all duration-200 hover:-translate-y-px hover:border-[color-mix(in_srgb,var(--primary)_35%,transparent)] hover:bg-[color-mix(in_srgb,var(--primary)_8%,transparent)]'
                return (
                  <li key={step.label} className="flex items-center gap-1.5">
                    {i > 0 && <ArrowRight size={12} className="shrink-0 opacity-60" />}
                    <HoverTooltip label={step.tip}>
                      {i === 0
                        ? <Link to="/pipeline" className={chipClass}>{chip}</Link>
                        : <span className={`${chipClass} cursor-default`}>{chip}</span>}
                    </HoverTooltip>
                  </li>
                )
              })}
            </ol>
            <p className="px-2">It then appears here automatically, linked to the deal.</p>
          </div>
          <Link
            to="/pipeline"
            className="group/open flex shrink-0 items-center gap-1.5 rounded-md border border-border px-3 py-1.5 text-xs font-semibold text-foreground transition-all duration-200 hover:border-primary hover:text-primary active:scale-95"
          >
            Open Pipeline <ArrowRight size={13} className="transition-transform duration-200 group-hover/open:translate-x-0.5" />
          </Link>
          <button
            type="button"
            onClick={hideOutsideNote}
            className="shrink-0 rounded p-1 text-muted-foreground transition-all duration-200 hover:rotate-90 hover:bg-muted hover:text-foreground"
            title="Hide this note"
            aria-label="Hide this note"
          >
            <X size={14} />
          </button>
        </div>
      )}

      {/* Tabs */}
      <div className="flex gap-0 mb-5 border-b border-border">
        <button
          onClick={() => setActiveTab('sent')}
          className={`px-4 py-2 text-sm font-semibold border-b-2 transition-colors -mb-px ${
            activeTab === 'sent'
              ? 'border-primary text-primary'
              : 'border-transparent text-muted-foreground hover:text-foreground'
          }`}
        >
          Proposals Sent
        </button>
        <button
          onClick={() => setActiveTab('details')}
          className={`px-4 py-2 text-sm font-semibold border-b-2 transition-colors -mb-px ${
            activeTab === 'details'
              ? 'border-primary text-primary'
              : 'border-transparent text-muted-foreground hover:text-foreground'
          }`}
        >
          Proposal Details
        </button>
      </div>

      {/* Filters */}
      <div className="flex flex-col sm:flex-row gap-3 items-center justify-between mb-4">
        <div className="relative w-full sm:max-w-xs">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search lead, email or subject…"
            className="input pl-9 h-9 text-sm w-full"
          />
        </div>
        <div className="flex items-center gap-3 text-xs font-semibold shrink-0">
          {isAccounts && (
            <label className="flex items-center gap-1.5 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={assignedToMe}
                onChange={(e) => setAssignedToMe(e.target.checked)}
                className="rounded border-input text-primary"
              />
              <span className="text-muted-foreground">Assigned to me</span>
            </label>
          )}
          {!showBoard && (
            <div className="flex items-center gap-2">
              <span className="text-muted-foreground">Status:</span>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="input py-1.5 px-2.5 text-xs w-auto font-medium"
              >
                <option value="all">All statuses</option>
                {statuses.map((s) => (
                  <option key={s.slug} value={s.slug}>{s.name}</option>
                ))}
              </select>
            </div>
          )}
        </div>
      </div>

      {isLoading ? (
        <div className="surface py-16 text-center text-sm text-muted-foreground">Loading…</div>
      ) : proposals.length === 0 ? (
        <div className="surface py-16 text-center text-sm text-muted-foreground">
          <FileSignature size={32} className="mx-auto text-muted-foreground/50 mb-3" />
          {hasFilters
            ? 'No proposals match your filters.'
            : activeTab === 'details'
              ? 'No proposals yet.'
              : 'No proposals sent yet.'}
          {!hasFilters && (
            <>
              {' '}
              <button onClick={() => navigate('/proposals/new')} className="text-primary hover:underline">Create one</button>
            </>
          )}
        </div>
      ) : showBoard ? (
        /* ── Board (Mattermost Boards-style: transparent columns, pill headers, clean cards) ── */
        <>
          <p className="text-[11px] text-muted-foreground mb-3 flex items-center gap-1">
            <GripVertical size={11} /> Drag a card into another column to update its status.
          </p>
          <div className="flex gap-6 overflow-x-auto pb-4 items-start">
            {statuses.map(({ slug: status, name }) => {
              const label = BOARD_LABELS[status] ?? name
              const cards = proposals.filter((p) => p.status === status)
              if (status === 'draft' && cards.length === 0) return null
              const isOver = overCol === status && dragId !== null
              return (
                <div
                  key={status}
                  onDragOver={(e) => { e.preventDefault(); setOverCol(status) }}
                  onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOverCol(null) }}
                  onDrop={(e) => { e.preventDefault(); handleDrop(status) }}
                  className="w-64 shrink-0"
                >
                  {/* Column header: status pill + count */}
                  <div className="flex items-center gap-2 mb-3 px-0.5">
                    <span className={`text-xs px-2.5 py-1 rounded-full font-medium ${statusChip(status)}`}>{label}</span>
                    <span className="text-xs text-muted-foreground font-medium">{cards.length}</span>
                  </div>

                  {/* Column body: transparent, highlights on drag-over */}
                  <div className={`space-y-2 min-h-[120px] max-h-[65vh] overflow-y-auto rounded-lg p-1 -m-1 transition-colors ${
                    isOver ? 'bg-primary/5 ring-1 ring-primary/30' : ''
                  }`}>
                    {cards.map((p) => (
                      <Link
                        key={p.id}
                        to={`/proposals/${p.id}`}
                        draggable
                        onDragStart={(e) => { setDragId(p.id); e.dataTransfer.effectAllowed = 'move' }}
                        onDragEnd={() => { setDragId(null); setOverCol(null) }}
                        className={`block bg-card rounded-md border border-border/80 shadow-sm p-3 cursor-grab active:cursor-grabbing hover:shadow-md hover:border-border transition-all ${dragId === p.id ? 'opacity-40' : ''}`}
                      >
                        <div className="font-semibold text-sm leading-snug">{p.lead_name}</div>
                        <div className="text-[11px] text-muted-foreground truncate mt-0.5">{p.subject}</div>
                        <div className="flex items-center gap-1.5 mt-2 flex-wrap">
                          {p.deadline && (
                            <span className={`inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded font-medium ${isOverdue(p) ? 'chip-destructive' : 'bg-muted text-muted-foreground'}`}>
                              <CalendarClock size={10} /> {fmtDate(p.deadline)}{isOverdue(p) ? ' ⚠' : ''}
                            </span>
                          )}
                          {p.status === 'signed' && (
                            <span className="inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded font-medium bg-muted text-muted-foreground">
                              <Receipt size={10} /> {INVOICE_LABELS[p.invoice_status]}
                            </span>
                          )}
                          {p.project_status === 'kickoff' && (
                            <span className="inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded font-medium chip-accent">
                              <Rocket size={10} /> Kickoff
                            </span>
                          )}
                        </div>
                        <div className="flex items-center justify-between mt-2 text-[10px] text-muted-foreground/80">
                          <span>{p.created_by_name || p.created_by}</span>
                          {handledBy(p) && <span className="font-medium">→ {handledBy(p)}</span>}
                        </div>
                      </Link>
                    ))}

                    {cards.length === 0 && isOver && (
                      <div className="text-[11px] text-center py-6 rounded-md border border-dashed border-primary/50 text-primary">
                        Drop here
                      </div>
                    )}

                    {/* Mattermost-style "+ New" at the foot of the entry column */}
                    {status === 'sent' && (
                      <button
                        onClick={() => navigate('/proposals/new')}
                        className="w-full flex items-center gap-1.5 px-2 py-1.5 rounded-md text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
                      >
                        <Plus size={12} /> New
                      </button>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        </>
      ) : (
        /* ── Table ── */
        <>
          <div className="surface overflow-hidden">
            <div className="overflow-x-auto">
              {activeTab === 'details' ? (
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs text-muted-foreground border-b border-border">
                    <th className="px-3 sm:px-6 py-3 font-medium w-12 whitespace-nowrap">S. No.</th>
                    <th className="px-3 sm:px-6 py-3 font-medium whitespace-nowrap">Proposal No.</th>
                    <th className="px-3 sm:px-6 py-3 font-medium">Company</th>
                    <th className="px-3 sm:px-6 py-3 font-medium">Sent Date / Created By</th>
                    <th className="px-3 sm:px-6 py-3 font-medium">PDF</th>
                    <th className="px-3 sm:px-6 py-3 font-medium">Due Date</th>
                  </tr>
                </thead>
                <tbody>
                  {proposals.map((p, i) => {
                    const { date, isSent } = sentOrCreated(p)
                    const pdfPath = proposalPdfPath(p)
                    return (
                      <tr
                        key={p.id}
                        onClick={() => navigate(`/proposals/${p.id}`)}
                        className="border-b last:border-0 border-border table-row-hover cursor-pointer"
                      >
                        <td className="px-3 sm:px-6 py-3 text-muted-foreground tabular-nums">{(page - 1) * PAGE_SIZE + i + 1}</td>
                        <td className="px-3 sm:px-6 py-3">
                          <Link to={`/proposals/${p.id}`} className="font-mono font-medium whitespace-nowrap hover:text-primary" onClick={(e) => e.stopPropagation()}>
                            {p.proposal_number || '—'}
                          </Link>
                        </td>
                        <td className="px-3 sm:px-6 py-3">
                          <div className="font-medium truncate max-w-[200px] sm:max-w-xs" title={proposalCompany(p)}>{proposalCompany(p)}</div>
                        </td>
                        <td className="px-3 sm:px-6 py-3">
                          <div className="whitespace-nowrap">
                            {fmtDateFull(date)}
                            {!isSent && (
                              <span className="ml-1.5 text-[10px] px-1.5 py-0.5 rounded font-medium bg-muted text-muted-foreground">Created</span>
                            )}
                          </div>
                          <div className="text-xs text-muted-foreground">{p.created_by_name || p.created_by}</div>
                        </td>
                        <td className="px-3 sm:px-6 py-3">
                          {pdfPath ? (
                            <button
                              onClick={(e) => { e.stopPropagation(); openProposalPdf(pdfPath, true) }}
                              className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline whitespace-nowrap"
                              title="Open proposal PDF"
                            >
                              <FileText size={14} /> View
                            </button>
                          ) : (
                            <span className="text-muted-foreground">—</span>
                          )}
                        </td>
                        <td className="px-3 sm:px-6 py-3 text-muted-foreground whitespace-nowrap">{fmtDateFull(proposalDueDate(p))}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
              ) : (
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs text-muted-foreground border-b border-border">
                    <th className="px-6 py-3 font-medium">Lead</th>
                    <th className="px-6 py-3 font-medium">Sent Date</th>
                    <th className="px-6 py-3 font-medium">Deadline</th>
                    <th className="px-6 py-3 font-medium">Reminder</th>
                    <th className="px-6 py-3 font-medium">Status</th>
                    <th className="px-6 py-3 font-medium">Created By</th>
                    <th className="px-6 py-3 font-medium">Handled By</th>
                  </tr>
                </thead>
                <tbody>
                  {proposals.map((p) => (
                    <tr 
                      key={p.id} 
                      onClick={() => navigate(`/proposals/${p.id}`)}
                      className="border-b last:border-0 border-border table-row-hover cursor-pointer"
                    >
                      <td className="px-6 py-3">
                        <Link to={`/proposals/${p.id}`} className="font-medium hover:text-primary" onClick={(e) => e.stopPropagation()}>
                          {p.lead_name}
                        </Link>
                        <div className="text-xs text-muted-foreground">{p.lead_email}</div>
                      </td>
                      <td className="px-6 py-3 text-muted-foreground">{fmtDateFull(p.sent_at)}</td>
                      <td className={`px-6 py-3 ${isOverdue(p) ? 'text-destructive font-medium' : 'text-muted-foreground'}`}>
                        {fmtDateFull(p.deadline)}{isOverdue(p) ? ' ⚠' : ''}
                      </td>
                      <td className="px-6 py-3 text-muted-foreground">{fmtDateFull(p.reminder_date)}</td>
                      <td className="px-6 py-3">
                        <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${statusChip(p.status)}`}>
                          {statusLabel(p.status, p.status_label)}
                        </span>
                        {hasVersions(p) && (
                          <span className="ml-1.5 text-[10px] px-1.5 py-0.5 rounded font-bold chip-primary" title={`${p.version_count} version(s) sent in the same email thread`}>
                            v{p.current_version}
                          </span>
                        )}
                      </td>
                      <td className="px-6 py-3 text-muted-foreground">{p.created_by_name || p.created_by}</td>
                      <td className="px-6 py-3 text-muted-foreground">{handledBy(p) ?? '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              )}
            </div>
          </div>

          {pages > 1 && (
            <div className="flex items-center justify-between mt-4 text-sm">
              <span className="text-muted-foreground text-xs">Page {page} of {pages}</span>
              <div className="flex gap-2">
                <button
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  disabled={page === 1}
                  className="flex items-center gap-1 px-3 py-1.5 rounded-lg border border-border text-xs font-medium disabled:opacity-40 hover:bg-muted transition-colors"
                >
                  <ChevronLeft size={14} /> Previous
                </button>
                <button
                  onClick={() => setPage((p) => Math.min(pages, p + 1))}
                  disabled={page >= pages}
                  className="flex items-center gap-1 px-3 py-1.5 rounded-lg border border-border text-xs font-medium disabled:opacity-40 hover:bg-muted transition-colors"
                >
                  Next <ChevronRight size={14} />
                </button>
              </div>
            </div>
          )}
        </>
      )}

      {/* Assign-on-drop modal: signed/accepted needs someone to handle the invoice */}
      {assignModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 modal-backdrop" onClick={() => setAssignModal(null)}>
          <div className="bg-card w-full max-w-sm rounded-xl border border-border shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="px-5 py-4 border-b border-border flex items-center justify-between">
              <h3 className="font-bold text-sm capitalize">Mark {assignModal.status}</h3>
              <button onClick={() => setAssignModal(null)} className="p-0.5 text-muted-foreground hover:text-foreground rounded">
                <X size={15} />
              </button>
            </div>
            <div className="p-5 space-y-3">
              <p className="text-xs text-muted-foreground">
                Moving <span className="font-medium text-foreground">{assignModal.proposal.lead_name}</span> to{' '}
                <span className="capitalize font-medium text-foreground">{assignModal.status}</span> — who will handle the invoice?
              </p>
              <select value={assignTo} onChange={(e) => setAssignTo(e.target.value)} className="input h-9 text-sm w-full" autoFocus>
                <option value="">Select team member…</option>
                {allUsers.map((u) => (
                  <option key={u.username} value={u.username}>{u.name}</option>
                ))}
              </select>
              <div className="flex justify-end gap-2 pt-1">
                <button
                  onClick={() => setAssignModal(null)}
                  className="px-4 py-2 rounded-lg text-sm font-medium border border-border text-muted-foreground hover:text-foreground"
                >
                  Cancel
                </button>
                <button
                  onClick={() => moveMutation.mutate({ id: assignModal.proposal.id, status: assignModal.status, assignee: assignTo })}
                  disabled={!assignTo || moveMutation.isPending}
                  className="button-primary px-4 py-2 rounded-lg text-sm font-medium disabled:opacity-50"
                >
                  {moveMutation.isPending ? 'Moving…' : 'Assign & Move'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

    </div>
  )
}
