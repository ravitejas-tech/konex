import { useRef, useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import toast from 'react-hot-toast'
import {
  Search, Plus, Upload, X, ChevronLeft, ChevronRight,
  ExternalLink, Trash2, BarChart3, Pencil, AlertTriangle, TrendingUp, TrendingDown, Minus, RefreshCw,
} from 'lucide-react'
import { createLead as createPocketBaseLead, deleteLead, getLeadFilterOptions, getLeadStats, HIGH_INTENT_TAGS, OPEN_LEADS, importLeadsFromCsv, listLeads, updateLead as updatePocketBaseLead, type PocketBaseLead, type PocketBaseLeadList } from '../api/leads'
import type { LeadStatus, LeadFilterOptions, LeadImportResult } from '../types'
import { LEAD_TAG_CHIP, LEAD_TAG_OPTIONS } from '../constants/leadTags'
import { confirmToast } from '../lib/confirmToast'
import { getExpleeStatus, syncExplee } from '../api/explee'
import { relativeTime } from '../lib/dealDetail'
import StatTile from '../components/StatTile'
import LeadModal from '../components/LeadModal'
import SourcePill from '../components/SourcePill'

const STATUS_OPTIONS: LeadStatus[] = ['new', 'contacted', 'replied', 'interested', 'converted', 'unsubscribed']

const statusColors: Record<LeadStatus, string> = {
  new: 'bg-muted text-muted-foreground',
  contacted: 'chip-accent',
  replied: 'chip-secondary',
  interested: 'chip-primary',
  converted: 'chip-primary',
  unsubscribed: 'chip-destructive',
}

const EMPTY_FORM = {
  name: '', email: '', company: '', phone: '',
  title: '', industry: '', city: '', state: '',
  country: '', linkedin_url: '', website: '',
  source: '', category: '', tag: '', notes: '',
}

const PAGE_SIZE = 50

type StatusFilter = LeadStatus | typeof OPEN_LEADS | ''
const DEFAULT_STATUS: StatusFilter = OPEN_LEADS

function LeadStats({ status, tag, onFilter }: {
  status: StatusFilter
  tag: string
  onFilter: (status: StatusFilter, tag?: string) => void
}) {
  const { data } = useQuery({ queryKey: ['leads', 'stats'], queryFn: getLeadStats })
  if (!data) return null

  const delta = data.addedThisWeek - data.addedLastWeek
  const TrendIcon = delta > 0 ? TrendingUp : delta < 0 ? TrendingDown : Minus
  const convertedRate = data.total ? Math.round((data.converted / data.total) * 100) : 0
  const unsubRate = data.total ? Math.round((data.unsubscribed / data.total) * 100) : 0

  return (
    <div className="mb-4 space-y-3">
      {data.highIntentUntouched > 0 && (
        <button
          onClick={() => onFilter('new', HIGH_INTENT_TAGS)}
          className="w-full flex items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/5 px-4 py-2.5 text-sm text-left hover:bg-destructive/10 transition-colors"
        >
          <AlertTriangle size={15} className="text-destructive shrink-0" />
          <span>
            <strong>{data.highIntentUntouched}</strong> hot / warm {data.highIntentUntouched === 1 ? 'lead has' : 'leads have'} not been contacted yet.
            Click to review.
          </span>
        </button>
      )}
      <div className="grid grid-cols-2 lg:grid-cols-6 gap-3">
        <StatTile label="Active" value={data.open} hint="Not converted or unsubscribed" onClick={() => onFilter(OPEN_LEADS)} active={status === OPEN_LEADS && !tag} />
        <StatTile label="Not contacted" value={data.untouched} hint="Status: new" onClick={() => onFilter('new')} active={status === 'new' && !tag} />
        <StatTile
          label="Hot · untouched"
          value={data.highIntentUntouched}
          hint="Hot / warm / high priority"
          tone={data.highIntentUntouched ? 'warn' : undefined}
          onClick={() => onFilter('new', HIGH_INTENT_TAGS)}
          active={status === 'new' && tag === HIGH_INTENT_TAGS}
        />
        <StatTile label="In conversation" value={data.inConversation} hint="Replied + interested" onClick={() => onFilter('replied')} />
        <StatTile
          label="Added · 7 days"
          value={data.addedThisWeek}
          hint={
            <span className="inline-flex items-center gap-1">
              <TrendIcon size={12} />
              {delta === 0 ? 'Same as prior week' : `${delta > 0 ? '+' : ''}${delta} vs prior week`}
            </span>
          }
        />
        <StatTile
          label="Converted"
          value={`${convertedRate}%`}
          hint={`${data.converted} converted · ${unsubRate}% unsubscribed`}
          onClick={() => onFilter('converted')}
          active={status === 'converted'}
        />
      </div>
    </div>
  )
}

export default function Leads() {
  const navigate = useNavigate()
  const [page, setPage] = useState(1)
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState<StatusFilter>(DEFAULT_STATUS)
  const [tagFilter, setTagFilter] = useState('')
  const [industryFilter, setIndustryFilter] = useState('')
  const [countryFilter, setCountryFilter] = useState('')
  const [categoryFilter, setCategoryFilter] = useState('')

  const [modalMode, setModalMode] = useState<'add' | 'edit' | null>(null)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [form, setForm] = useState(EMPTY_FORM)

  function openEditModal(lead: PocketBaseLead) {
    setForm({
      name: lead.name,
      email: lead.email,
      company: lead.company || '',
      phone: lead.phone || '',
      title: lead.title || '',
      industry: lead.industry || '',
      city: lead.city || '',
      state: lead.state || '',
      country: lead.country || '',
      linkedin_url: lead.linkedin_url || '',
      website: lead.website || '',
      source: lead.source || '',
      category: lead.category || '',
      tag: (lead as any).tag || '',
      notes: lead.notes || '',
    })
    setEditingId(lead.id)
    setModalMode('edit')
  }
  const [importResult, setImportResult] = useState<LeadImportResult | null>(null)
  const [importing, setImporting] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const qc = useQueryClient()

  // Reset to page 1 whenever filters change
  const resetPage = () => setPage(1)

  const { data, isLoading, isError } = useQuery<PocketBaseLeadList>({
    queryKey: ['leads', page, search, statusFilter, tagFilter, industryFilter, countryFilter, categoryFilter],
    queryFn: () => listLeads({
      page,
      perPage: PAGE_SIZE,
      search: search || undefined,
      status: statusFilter || undefined,
      tag: tagFilter || undefined,
      industry: industryFilter || undefined,
      country: countryFilter || undefined,
      category: categoryFilter || undefined,
    }),
    keepPreviousData: true,
  } as any)

  const { data: filterOpts } = useQuery<LeadFilterOptions>({
    queryKey: ['lead-filter-options'],
    queryFn: getLeadFilterOptions,
    staleTime: 5 * 60 * 1000,
  })

  const deleteMutation = useMutation({
    mutationFn: deleteLead,
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['leads'] }); toast.success('Lead deleted') },
    onError: () => toast.error('Failed to delete lead'),
  })

  const updateStatus = useMutation({
    mutationFn: ({ id, status }: { id: string; status: LeadStatus }) =>
      updatePocketBaseLead(id, { status }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['leads'] }),
    onError: () => toast.error('Failed to update status'),
  })

  const createLead = useMutation({
    mutationFn: (body: typeof EMPTY_FORM) => createPocketBaseLead(body),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['leads'] })
      qc.invalidateQueries({ queryKey: ['lead-filter-options'] })
      qc.invalidateQueries({ queryKey: ['deals'] })
      toast.success('Lead added')
      setModalMode(null)
      setForm(EMPTY_FORM)
    },
    onError: (err: any) => {
      const detail = err?.response?.data?.detail
      toast.error(detail === 'Lead with this email already exists' ? 'Email already exists' : 'Failed to add lead')
    },
  })

  const updateLeadMutation = useMutation({
    mutationFn: ({ id, body }: { id: string; body: Partial<typeof EMPTY_FORM> }) => updatePocketBaseLead(id, body),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['leads'] })
      qc.invalidateQueries({ queryKey: ['lead-filter-options'] })
      qc.invalidateQueries({ queryKey: ['deals'] })
      toast.success('Lead updated')
      setModalMode(null)
      setForm(EMPTY_FORM)
    },
    onError: () => toast.error('Failed to update lead'),
  })

  const { data: expleeStatus } = useQuery({ queryKey: ['explee-status'], queryFn: getExpleeStatus, staleTime: 60 * 1000 })
  const expleeSync = useMutation({
    mutationFn: syncExplee,
    onSuccess: (result) => {
      qc.invalidateQueries({ queryKey: ['leads'] })
      qc.invalidateQueries({ queryKey: ['lead-filter-options'] })
      qc.invalidateQueries({ queryKey: ['lead-messages'] })
      qc.invalidateQueries({ queryKey: ['deals'] })
      toast.success(`Explee: ${result.leads_created} new leads · ${result.messages_added} new emails`)
      if (result.errors.length) toast.error(`${result.errors.length} Explee leads could not be synced`)
    },
    onError: (err: any) => toast.error(err?.response?.data?.message || 'Explee sync failed'),
    onSettled: () => qc.invalidateQueries({ queryKey: ['explee-status'] }),
  })

  async function handleImport(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (!file) return
    e.target.value = ''
    setImporting(true)
    setImportResult(null)
    try {
      const data = await importLeadsFromCsv(file)
      setImportResult(data)
      qc.invalidateQueries({ queryKey: ['leads'] })
      qc.invalidateQueries({ queryKey: ['lead-filter-options'] })
      toast.success(`Imported ${data.imported} · Updated ${data.updated}`)
    } catch (err: any) {
      qc.invalidateQueries({ queryKey: ['leads'] })
      qc.invalidateQueries({ queryKey: ['lead-filter-options'] })
      toast.error(err instanceof Error ? err.message : 'Import failed')
    } finally {
      setImporting(false)
    }
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!form.name.trim() || !form.email.trim()) return
    
    if (modalMode === 'edit' && editingId) {
      const { email, ...updatePayload } = form
      updateLeadMutation.mutate({ id: editingId, body: updatePayload })
    } else {
      createLead.mutate(form)
    }
  }

  const leads: PocketBaseLead[] = data?.items ?? []
  const total = data?.total ?? 0
  const pages = data?.pages ?? 1

  return (
    <div className="flex flex-col h-[calc(100vh-4rem)]">
      {/* Header */}
      <div className="flex items-center justify-between mb-5">
        <div>
          <h1 className="text-2xl font-bold">Leads</h1>
          <p className="text-sm text-muted-foreground mt-0.5">{total.toLocaleString()} {statusFilter === OPEN_LEADS && !tagFilter ? 'active' : 'matching'} leads</p>
        </div>
        <div className="flex gap-2">
          {expleeStatus?.configured && (
            <button
              onClick={() => expleeSync.mutate()}
              disabled={expleeSync.isPending || expleeStatus.running}
              title={expleeStatus.last_run_at
                ? `Hot leads and their emails sync every ${expleeStatus.interval_minutes || '–'} min · last sync ${relativeTime(expleeStatus.last_run_at)}`
                : 'Pull hot leads and their email threads from Explee'}
              className="flex items-center gap-1.5 px-3 py-2 text-sm border border-border rounded-lg hover:bg-muted disabled:opacity-50 transition-colors"
            >
              <RefreshCw size={14} className={expleeSync.isPending || expleeStatus.running ? 'animate-spin' : undefined} />
              {expleeSync.isPending || expleeStatus.running ? 'Syncing…' : 'Sync Explee'}
            </button>
          )}
          <input ref={fileInputRef} type="file" accept=".csv" className="hidden" onChange={handleImport} />
          <button
            onClick={() => fileInputRef.current?.click()}
            disabled={importing}
            className="flex items-center gap-1.5 px-3 py-2 text-sm border border-border rounded-lg hover:bg-muted disabled:opacity-50 transition-colors"
          >
            <Upload size={14} />
            {importing ? 'Importing…' : 'Import CSV'}
          </button>
          <button
            onClick={() => { setForm(EMPTY_FORM); setModalMode('add') }}
            className="button-primary flex items-center gap-1.5 px-3 py-2 text-sm rounded-lg transition-colors"
          >
            <Plus size={14} />
            Add Lead
          </button>
        </div>
      </div>

      {/* Import result banner */}
      {importResult && (
        <div className="mb-4 flex items-center justify-between rounded-lg info-banner px-4 py-3 text-sm">
          <span>
            <strong>{importResult.imported}</strong> imported · <strong>{importResult.updated}</strong> updated ·{' '}
            <strong>{importResult.skipped}</strong> skipped · <strong>{importResult.errors}</strong> invalid
            {' '}out of <strong>{importResult.total}</strong> rows
          </span>
          <button onClick={() => setImportResult(null)}><X size={14} /></button>
        </div>
      )}

      <LeadStats
        status={statusFilter}
        tag={tagFilter}
        onFilter={(st, tg = '') => { setStatusFilter(st); setTagFilter(tg); resetPage() }}
      />

      {/* Filters */}
      <div className="flex flex-wrap gap-2 mb-4">
        <div className="relative">
          <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <input
            type="text"
            placeholder="Search name or email…"
            value={search}
            onChange={e => { setSearch(e.target.value); resetPage() }}
            className="pl-8 pr-3 py-1.5 text-sm border border-input rounded-lg bg-card text-foreground focus:outline-none focus:ring-2 focus:ring-ring w-52"
          />
        </div>

        {([
          { value: statusFilter, setter: (v: string) => { setStatusFilter(v as StatusFilter); resetPage() }, placeholder: 'All statuses', opts: STATUS_OPTIONS, leading: [{ value: OPEN_LEADS, label: 'Active (not converted)' }] },
          { value: tagFilter, setter: (v: string) => { setTagFilter(v); resetPage() }, placeholder: 'All tags', opts: LEAD_TAG_OPTIONS.map(t => t.value), leading: [{ value: HIGH_INTENT_TAGS, label: 'High intent (hot / warm / priority)' }] },
          { value: categoryFilter, setter: (v: string) => { setCategoryFilter(v); resetPage() }, placeholder: 'All categories', opts: filterOpts?.categories ?? [] },
          { value: industryFilter, setter: (v: string) => { setIndustryFilter(v); resetPage() }, placeholder: 'All industries', opts: filterOpts?.industries ?? [] },
          { value: countryFilter, setter: (v: string) => { setCountryFilter(v); resetPage() }, placeholder: 'All countries', opts: filterOpts?.countries ?? [] },
        ] as any[]).map(({ value, setter, placeholder, opts, leading }) => (
          <select
            key={placeholder}
            value={value}
            onChange={e => setter(e.target.value)}
            className="border border-input rounded-lg px-2.5 py-1.5 text-sm bg-card text-foreground focus:outline-none focus:ring-2 focus:ring-ring max-w-[170px]"
          >
            <option value="">{placeholder}</option>
            {(leading ?? []).map((o: { value: string; label: string }) => <option key={o.value} value={o.value}>{o.label}</option>)}
            {opts.map((o: string) => <option key={o} value={o}>{o}</option>)}
          </select>
        ))}

        {(search || statusFilter !== DEFAULT_STATUS || tagFilter || categoryFilter || industryFilter || countryFilter) && (
          <button
            onClick={() => { setSearch(''); setStatusFilter(DEFAULT_STATUS); setTagFilter(''); setCategoryFilter(''); setIndustryFilter(''); setCountryFilter(''); resetPage() }}
            className="text-xs text-muted-foreground hover:text-foreground px-2 py-1.5 border border-border rounded-lg"
          >
            Reset filters
          </button>
        )}
      </div>

      {/* Table */}
        <div className="surface overflow-hidden flex-1 min-h-0 flex flex-col">
        <div className="overflow-auto flex-1">
          {isLoading ? (
            <div className="py-16 text-center text-sm text-muted-foreground">Loading…</div>
          ) : isError ? (
            <div role="alert" className="py-16 text-center text-sm text-destructive">
              Unable to load leads from PocketBase. Check your access and connection, then retry.
            </div>
          ) : !leads.length ? (
            <div className="py-16 text-center text-sm text-muted-foreground">
              {statusFilter === OPEN_LEADS && !search && !tagFilter ? 'All caught up. No active leads.' : 'No leads found'}
            </div>
          ) : (
            <table className="w-full text-sm min-w-[1100px]">
              <thead className="sticky top-0 bg-card z-10">
                <tr className="text-left text-xs text-muted-foreground border-b border-border">
                  <th className="px-4 py-3 font-medium">Name</th>
                  <th className="px-4 py-3 font-medium">Email</th>
                  <th className="px-4 py-3 font-medium">Title</th>
                  <th className="px-4 py-3 font-medium">Company</th>
                  <th className="px-4 py-3 font-medium">Industry</th>
                  <th className="px-4 py-3 font-medium">Location</th>
                  <th className="px-4 py-3 font-medium">Tag</th>
                  <th className="px-4 py-3 font-medium">Links</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {leads.map((lead) => (
                  <tr 
                    key={lead.id} 
                    onClick={() => openEditModal(lead)}
                    className="border-b last:border-0 border-border table-row-hover cursor-pointer"
                  >
                    <td className="px-4 py-2.5 font-medium whitespace-nowrap">
                      {lead.name}
                      {lead.source && <SourcePill source={lead.source} className="ml-2" />}
                    </td>
                    <td className="px-4 py-2.5 text-muted-foreground whitespace-nowrap">{lead.email}</td>
                    <td className="px-4 py-2.5 text-muted-foreground whitespace-nowrap">{lead.title ?? '—'}</td>
                    <td className="px-4 py-2.5 text-muted-foreground whitespace-nowrap">{lead.company ?? '—'}</td>
                    <td className="px-4 py-2.5 text-muted-foreground whitespace-nowrap">{lead.industry ?? '—'}</td>
                    <td className="px-4 py-2.5 text-muted-foreground whitespace-nowrap text-xs">
                      {[lead.city, lead.state, lead.country].filter(Boolean).join(', ') || '—'}
                    </td>
                    <td className="px-4 py-2.5 whitespace-nowrap">
                      {lead.tag
                        ? <span className={`text-xs font-medium px-2 py-0.5 rounded-full ${LEAD_TAG_CHIP[lead.tag] ?? 'badge-subtle'}`}>{lead.tag}</span>
                        : <span className="text-muted-foreground">—</span>}
                    </td>
                    <td className="px-4 py-2.5 whitespace-nowrap">
                      <div className="flex gap-2">
                        {lead.linkedin_url && (
                          <a href={lead.linkedin_url} target="_blank" rel="noreferrer"
                            className="link-primary" title="LinkedIn" onClick={(e) => e.stopPropagation()}>
                            <ExternalLink size={13} />
                          </a>
                        )}
                        {lead.website && (
                          <a href={lead.website} target="_blank" rel="noreferrer"
                            className="text-muted-foreground hover:text-foreground" title={lead.website} onClick={(e) => e.stopPropagation()}>
                            <ExternalLink size={13} />
                          </a>
                        )}
                        {!lead.linkedin_url && !lead.website && <span className="text-muted-foreground">—</span>}
                      </div>
                    </td>
                    <td className="px-4 py-2.5" onClick={(e) => e.stopPropagation()}>
                      <select
                        value={lead.status}
                        onChange={e => updateStatus.mutate({ id: lead.id, status: e.target.value as LeadStatus })}
                        className={`text-xs px-2 py-0.5 rounded-full font-medium border-0 cursor-pointer ${statusColors[lead.status]}`}
                      >
                        {STATUS_OPTIONS.map(s => <option key={s} value={s}>{s}</option>)}
                      </select>
                    </td>
                    <td className="px-4 py-2.5 text-right" onClick={(e) => e.stopPropagation()}>
                      <div className="flex items-center justify-end gap-2">
                        <button
                          disabled
                          onClick={() => navigate(`/leads/${lead.id}/vpi`)}
                          className="flex items-center gap-1.5 text-xs font-medium px-2.5 py-1.5 border border-border rounded-lg hover:bg-muted transition-colors whitespace-nowrap"
                          title="VPI scoring is not yet migrated to PocketBase"
                        >
                          <BarChart3 size={13} />
                          Evaluate VPI
                        </button>
                        <button
                          onClick={() => openEditModal(lead)}
                          className="text-muted-foreground hover:text-foreground transition-colors"
                          title="Edit Lead"
                        >
                          <Pencil size={13} />
                        </button>
                        <button
                          onClick={() => confirmToast({ message: `Delete lead "${lead.name}"?`, onConfirm: () => deleteMutation.mutate(lead.id) })}
                          className="text-muted-foreground hover:text-destructive transition-colors"
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        {/* Pagination */}
        {pages > 1 && (
          <div className="border-t border-border px-5 py-3 flex items-center justify-between text-sm">
            <span className="text-muted-foreground">
              Page {page} of {pages} &nbsp;·&nbsp; {total.toLocaleString()} leads
            </span>
            <div className="flex gap-1">
              <button
                disabled={page === 1}
                onClick={() => setPage(p => p - 1)}
                className="p-1.5 rounded-lg border border-border hover:bg-muted disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <ChevronLeft size={14} />
              </button>
              {Array.from({ length: Math.min(pages, 7) }, (_, i) => {
                const p = pages <= 7 ? i + 1
                  : page <= 4 ? i + 1
                  : page >= pages - 3 ? pages - 6 + i
                  : page - 3 + i
                return (
                  <button
                    key={p}
                    onClick={() => setPage(p)}
                    className={`w-8 h-8 rounded-lg text-xs font-medium ${p === page ? 'bg-foreground text-background' : 'border border-border hover:bg-muted'}`}
                  >
                    {p}
                  </button>
                )
              })}
              <button
                disabled={page === pages}
                onClick={() => setPage(p => p + 1)}
                className="p-1.5 rounded-lg border border-border hover:bg-muted disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <ChevronRight size={14} />
              </button>
            </div>
          </div>
        )}
      </div>

      {modalMode && (
        <LeadModal
          mode={modalMode}
          leadId={modalMode === 'edit' ? editingId ?? undefined : undefined}
          form={form}
          status={leads.find(l => l.id === editingId)?.status}
          saving={createLead.isPending || updateLeadMutation.isPending}
          onChange={(name, value) => setForm(f => ({ ...f, [name]: value }))}
          onSubmit={handleSubmit}
          onClose={() => { setModalMode(null); setForm(EMPTY_FORM) }}
          onDelete={modalMode === 'edit' && editingId ? () => confirmToast({
            message: `Delete lead "${form.name}"?`,
            onConfirm: () => { deleteMutation.mutate(editingId); setModalMode(null); setForm(EMPTY_FORM) },
          }) : undefined}
        />
      )}
    </div>
  )
}
