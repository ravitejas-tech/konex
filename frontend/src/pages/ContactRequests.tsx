import { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import { Search, ChevronLeft, ChevronRight, X, Mailbox, UserPlus, AlertTriangle, TrendingUp, TrendingDown, Minus } from 'lucide-react'
import { createLead } from '../api/leads'
import { escapeFilterValue, listRecordPage, listRecords, updateRecord } from '../api/records'
import StatTile from '../components/StatTile'
import type { ContactRequest, ContactRequestStatus } from '../types'

const STATUS_OPTIONS: ContactRequestStatus[] = ['NEW', 'IN_PROGRESS', 'CLOSED']

const statusColors: Record<ContactRequestStatus, string> = {
  NEW: 'bg-muted text-muted-foreground',
  IN_PROGRESS: 'chip-accent',
  CLOSED: 'chip-primary',
}

const PAGE_SIZE = 50

// 'OPEN' is the default view: everything still needing a response (not closed).
type StatusFilter = ContactRequestStatus | 'OPEN' | ''
const DEFAULT_FILTER: StatusFilter = 'OPEN'

const DAY = 24 * 60 * 60 * 1000
const STALE_AFTER_DAYS = 2

function formatAge(ms: number): string {
  const hours = Math.floor(ms / (60 * 60 * 1000))
  if (hours < 1) return 'just now'
  if (hours < 24) return `${hours}h`
  return `${Math.floor(hours / 24)}d`
}

interface PocketBaseContactRequest {
  id: string
  store_brand_name: string
  full_name: string
  work_email: string
  message?: string
  status: ContactRequestStatus
  created: string
  updated: string
}

function mapContactRequest(record: PocketBaseContactRequest): ContactRequest {
  return {
    id: record.id,
    storeBrandName: record.store_brand_name,
    fullName: record.full_name,
    workEmail: record.work_email,
    message: record.message,
    status: record.status,
    createdAt: record.created,
    updatedAt: record.updated,
  }
}

interface StatRecord {
  status: ContactRequestStatus
  created: string
  updated: string
}

function InquiryStats({ filter, onFilter }: { filter: StatusFilter; onFilter: (f: StatusFilter) => void }) {
  const { data } = useQuery({
    queryKey: ['contact-requests', 'stats'],
    queryFn: () => listRecords<StatRecord>('contact_requests', { fields: 'status,created,updated' }),
  })
  if (!data) return null

  const now = Date.now()
  const open = data.filter((r) => r.status !== 'CLOSED')
  const fresh = data.filter((r) => r.status === 'NEW')
  const inProgress = data.filter((r) => r.status === 'IN_PROGRESS')
  const closed = data.filter((r) => r.status === 'CLOSED')
  const stale = open.filter((r) => now - new Date(r.created).getTime() > STALE_AFTER_DAYS * DAY)
  const oldest = open.reduce((max, r) => Math.max(max, now - new Date(r.created).getTime()), 0)

  const inWindow = (from: number, to: number) =>
    data.filter((r) => { const t = new Date(r.created).getTime(); return t > now - to * DAY && t <= now - from * DAY }).length
  const thisWeek = inWindow(0, 7)
  const lastWeek = inWindow(7, 14)
  const delta = thisWeek - lastWeek

  const resolveRate = data.length ? Math.round((closed.length / data.length) * 100) : 0
  const avgResolveMs = closed.length
    ? closed.reduce((sum, r) => sum + (new Date(r.updated).getTime() - new Date(r.created).getTime()), 0) / closed.length
    : 0

  const TrendIcon = delta > 0 ? TrendingUp : delta < 0 ? TrendingDown : Minus

  return (
    <div className="mb-4 space-y-3">
      {stale.length > 0 && (
        <div className="flex items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/5 px-4 py-2.5 text-sm">
          <AlertTriangle size={15} className="text-destructive shrink-0" />
          <span>
            <strong>{stale.length}</strong> open {stale.length === 1 ? 'inquiry has' : 'inquiries have'} been waiting
            over {STALE_AFTER_DAYS} days. The oldest is {formatAge(oldest)} old.
          </span>
        </div>
      )}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <StatTile label="Open" value={open.length} hint="New + in progress" onClick={() => onFilter('OPEN')} active={filter === 'OPEN'} />
        <StatTile label="New · unanswered" value={fresh.length} hint="Never picked up" tone={fresh.length ? 'warn' : undefined} onClick={() => onFilter('NEW')} active={filter === 'NEW'} />
        <StatTile label="In progress" value={inProgress.length} hint="Being handled" onClick={() => onFilter('IN_PROGRESS')} active={filter === 'IN_PROGRESS'} />
        <StatTile
          label="Received · 7 days"
          value={thisWeek}
          hint={
            <span className="inline-flex items-center gap-1">
              <TrendIcon size={12} />
              {delta === 0 ? 'Same as prior week' : `${delta > 0 ? '+' : ''}${delta} vs prior week`}
            </span>
          }
        />
        <StatTile
          label="Resolved"
          value={`${resolveRate}%`}
          hint={closed.length ? `${closed.length} closed · avg ${formatAge(avgResolveMs)} to close` : 'Nothing closed yet'}
          onClick={() => onFilter('CLOSED')}
          active={filter === 'CLOSED'}
        />
      </div>
    </div>
  )
}

export default function ContactRequests() {
  const [page, setPage] = useState(1)
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState<StatusFilter>(DEFAULT_FILTER)
  
  const [selectedRequest, setSelectedRequest] = useState<ContactRequest | null>(null)
  const qc = useQueryClient()

  const resetPage = () => setPage(1)

  const { data, isLoading, isError } = useQuery({
    queryKey: ['contact-requests', page, search, statusFilter],
    queryFn: async () => {
      const conditions = []
      if (search) {
        const value = escapeFilterValue(search)
        conditions.push(`(full_name ~ ${value} || work_email ~ ${value} || store_brand_name ~ ${value})`)
      }
      if (statusFilter === 'OPEN') conditions.push(`status != 'CLOSED'`)
      else if (statusFilter) conditions.push(`status = ${escapeFilterValue(statusFilter)}`)
      const result = await listRecordPage<PocketBaseContactRequest>('contact_requests', {
        page,
        perPage: PAGE_SIZE,
        // Open items: longest-waiting first so nothing gets buried; otherwise newest first.
        sort: statusFilter === 'OPEN' ? 'created' : '-created',
        filter: conditions.length ? conditions.join(' && ') : undefined,
      })
      return { ...result, items: result.items.map(mapContactRequest) }
    },
  })

  const updateStatus = useMutation({
    mutationFn: async ({ id, status }: { id: string | number; status: ContactRequestStatus }) =>
      mapContactRequest(await updateRecord<PocketBaseContactRequest>('contact_requests', id, { status })),
    onSuccess: (data) => {
      qc.invalidateQueries({ queryKey: ['contact-requests'] })
      if (selectedRequest?.id === data.id) {
        setSelectedRequest(data)
      }
      toast.success('Status updated')
    },
    onError: (error) => toast.error(error instanceof Error ? error.message : 'Failed to update status'),
  })

  const convertToLead = useMutation({
    mutationFn: (req: ContactRequest) =>
      createLead({
        name: req.fullName,
        email: req.workEmail,
        company: req.storeBrandName,
        source: 'Website Contact Form',
        category: 'Inbound',
        notes: req.message || '',
      }),
    onSuccess: async (_, req) => {
      toast.success('Successfully converted to lead')
      await qc.invalidateQueries({ queryKey: ['leads'] })
      updateStatus.mutate({ id: req.id, status: 'CLOSED' })
    },
    onError: (error) => toast.error(error instanceof Error ? error.message : 'Failed to convert to lead'),
  })

  const requests = data?.items ?? []
  const total = data?.totalItems ?? 0
  const pages = data?.totalPages ?? 1

  return (
    <div className="flex flex-col h-[calc(100vh-4rem)]">
      {/* Header */}
      <div className="flex items-center justify-between mb-5">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <Mailbox size={24} className="text-primary" />
            Contact Requests
          </h1>
          <p className="text-sm text-muted-foreground mt-0.5">{total.toLocaleString()} {statusFilter === 'OPEN' ? 'open' : 'matching'} inquiries</p>
        </div>
      </div>

      <InquiryStats filter={statusFilter} onFilter={(f) => { setStatusFilter(f); resetPage() }} />

      {/* Filters */}
      <div className="flex flex-wrap gap-2 mb-4">
        <div className="relative">
          <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <input
            type="text"
            placeholder="Search name, email or brand…"
            value={search}
            onChange={e => { setSearch(e.target.value); resetPage() }}
            className="pl-8 pr-3 py-1.5 text-sm border border-input rounded-lg bg-card text-foreground focus:outline-none focus:ring-2 focus:ring-ring w-64"
          />
        </div>

        <select
          value={statusFilter}
          onChange={e => { setStatusFilter(e.target.value as StatusFilter); resetPage() }}
          className="border border-input rounded-lg px-2.5 py-1.5 text-sm bg-card text-foreground focus:outline-none focus:ring-2 focus:ring-ring max-w-[170px]"
        >
          <option value="OPEN">Open (not closed)</option>
          <option value="">All statuses</option>
          {STATUS_OPTIONS.map((o: string) => <option key={o} value={o}>{o.replace('_', ' ')}</option>)}
        </select>

        {(search || statusFilter !== DEFAULT_FILTER) && (
          <button
            onClick={() => { setSearch(''); setStatusFilter(DEFAULT_FILTER); resetPage() }}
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
              Unable to load contact requests from PocketBase.
            </div>
          ) : !requests.length ? (
            <div className="py-16 text-center text-sm text-muted-foreground">
              {statusFilter === 'OPEN' && !search ? 'All caught up. No open inquiries.' : 'No contact requests found'}
            </div>
          ) : (
            <table className="w-full text-sm min-w-[900px]">
              <thead className="sticky top-0 bg-card z-10">
                <tr className="text-left text-xs text-muted-foreground border-b border-border">
                  <th className="px-4 py-3 font-medium">Brand/Store Name</th>
                  <th className="px-4 py-3 font-medium">Full Name</th>
                  <th className="px-4 py-3 font-medium">Work Email</th>
                  <th className="px-4 py-3 font-medium">Date</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {requests.map((req: ContactRequest) => (
                  <tr 
                    key={req.id} 
                    className="border-b last:border-0 border-border table-row-hover cursor-pointer"
                    onClick={() => setSelectedRequest(req)}
                  >
                    <td className="px-4 py-3 font-medium whitespace-nowrap">
                      {req.storeBrandName}
                      {req.status !== 'CLOSED' && Date.now() - new Date(req.createdAt).getTime() > STALE_AFTER_DAYS * DAY && (
                        <span className="ml-2 text-[10px] px-1.5 py-0.5 rounded chip-destructive font-medium">
                          Waiting {formatAge(Date.now() - new Date(req.createdAt).getTime())}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-muted-foreground whitespace-nowrap">{req.fullName}</td>
                    <td className="px-4 py-3 text-muted-foreground whitespace-nowrap">{req.workEmail}</td>
                    <td className="px-4 py-3 text-muted-foreground whitespace-nowrap text-xs">
                      {new Date(req.createdAt).toLocaleDateString()} {new Date(req.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap" onClick={e => e.stopPropagation()}>
                      <select
                        value={req.status}
                        onChange={e => updateStatus.mutate({ id: req.id, status: e.target.value as ContactRequestStatus })}
                        className={`text-xs px-2 py-1 rounded-full font-medium border-0 cursor-pointer ${statusColors[req.status]}`}
                      >
                        {STATUS_OPTIONS.map(s => <option key={s} value={s}>{s.replace('_', ' ')}</option>)}
                      </select>
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap text-right" onClick={e => e.stopPropagation()}>
                      <button
                        onClick={() => convertToLead.mutate(req)}
                        className="text-xs flex items-center gap-1.5 px-2.5 py-1.5 border border-border rounded-lg hover:bg-muted ml-auto"
                        title="Convert to Lead"
                      >
                        <UserPlus size={13} />
                        Convert to Lead
                      </button>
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
              Page {page} of {pages} &nbsp;·&nbsp; {total.toLocaleString()} requests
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

      {/* Detail modal */}
      {selectedRequest && (
        <div className="fixed inset-0 z-50 flex items-center justify-center modal-backdrop">
          <div className="surface w-full max-w-lg mx-4 max-h-[90vh] flex flex-col">
            <div className="flex items-center justify-between px-6 py-4 border-b border-border">
              <h2 className="text-base font-semibold">Contact Request Details</h2>
              <button onClick={() => setSelectedRequest(null)} className="text-muted-foreground hover:text-foreground">
                <X size={16} />
              </button>
            </div>
            <div className="px-6 py-5 overflow-y-auto space-y-4">
              
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <div className="text-xs text-muted-foreground mb-1 uppercase tracking-wider font-semibold">Brand / Store</div>
                  <div className="text-sm font-medium">{selectedRequest.storeBrandName}</div>
                </div>
                <div>
                  <div className="text-xs text-muted-foreground mb-1 uppercase tracking-wider font-semibold">Full Name</div>
                  <div className="text-sm font-medium">{selectedRequest.fullName}</div>
                </div>
                <div>
                  <div className="text-xs text-muted-foreground mb-1 uppercase tracking-wider font-semibold">Work Email</div>
                  <div className="text-sm">
                    <a href={`mailto:${selectedRequest.workEmail}`} className="link-primary hover:underline">{selectedRequest.workEmail}</a>
                  </div>
                </div>
                <div>
                  <div className="text-xs text-muted-foreground mb-1 uppercase tracking-wider font-semibold">Date Submitted</div>
                  <div className="text-sm text-muted-foreground">
                    {new Date(selectedRequest.createdAt).toLocaleString()}
                  </div>
                </div>
              </div>

              <div className="pt-2">
                <div className="text-xs text-muted-foreground mb-1 uppercase tracking-wider font-semibold">Status</div>
                <select
                  value={selectedRequest.status}
                  onChange={e => updateStatus.mutate({ id: selectedRequest.id, status: e.target.value as ContactRequestStatus })}
                  className={`text-sm px-3 py-1.5 rounded-lg font-medium border-0 cursor-pointer ${statusColors[selectedRequest.status]} w-full max-w-[200px] mt-1 appearance-none bg-border`}
                >
                  {STATUS_OPTIONS.map(s => <option key={s} value={s} className="bg-card text-foreground">{s.replace('_', ' ')}</option>)}
                </select>
              </div>

              <div className="pt-4 border-t border-border">
                <div className="text-xs text-muted-foreground mb-2 uppercase tracking-wider font-semibold">Message</div>
                <div className="text-sm bg-muted/50 p-4 rounded-lg whitespace-pre-wrap leading-relaxed min-h-[100px]">
                  {selectedRequest.message || <span className="text-muted-foreground italic">No message provided.</span>}
                </div>
              </div>

            </div>
            <div className="flex justify-end gap-2 px-6 py-4 border-t border-border">
              <button
                type="button"
                onClick={() => {
                  convertToLead.mutate(selectedRequest)
                  setSelectedRequest(null)
                }}
                className="px-4 py-2 text-sm button-primary rounded-lg flex items-center gap-2"
              >
                <UserPlus size={14} />
                Convert to Lead
              </button>
              <button
                type="button"
                onClick={() => setSelectedRequest(null)}
                className="px-4 py-2 text-sm border border-border rounded-lg hover:bg-muted"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
