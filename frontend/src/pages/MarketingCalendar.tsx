import { useEffect, useState, useMemo } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Plus, CalendarDays, List, ChevronLeft, ChevronRight, X, Pencil, Trash2, Settings, ExternalLink } from 'lucide-react'
import toast from 'react-hot-toast'
import { deleteCalendarEntry, deleteSocialPost, postDate, updateSocialPost, listCalendarConfig, listCalendarEntries, listMarketingCampaigns, listSocialPosts, type PocketBaseCalendarConfig, type PocketBaseCalendarEntry, type PocketBaseMarketingCampaign, type SocialPost } from '../api/calendar'
import type { CalendarEntry, ContentStatus, CalendarConfigItem } from '../types'
import CalendarEntryModal from '../components/CalendarEntryModal'
import CalendarSettings from '../components/CalendarSettings'
import PostChip from '../components/PostChip'
import EntryPostsSection from '../components/EntryPostsSection'
import { APPROVAL_STYLE, PLATFORM_STYLE, approvalState, summarizeApproval, tint, type ApprovalState } from '../lib/platforms'
import { confirmToast } from '../lib/confirmToast'

// ── Helpers ───────────────────────────────────────────────────────────────────

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
]

const STATUS_CONFIG: Record<ContentStatus, { label: string; cls: string }> = {
  idea:        { label: 'Idea',        cls: 'bg-muted text-muted-foreground' },
  in_progress: { label: 'In Progress', cls: 'chip-primary' },
  review:      { label: 'Review',      cls: 'chip-secondary' },
  scheduled:   { label: 'Scheduled',   cls: 'chip-accent' },
  published:   { label: 'Published',   cls: 'bg-emerald-100 text-emerald-700' },
  on_hold:     { label: 'On Hold',     cls: 'chip-destructive' },
  cancelled:   { label: 'Cancelled',   cls: 'bg-muted text-muted-foreground line-through' },
}

const SUMMARY_LABEL: Record<ApprovalState, string> = { pending: 'awaiting approval', approved: 'approved', changes: 'need changes' }

/** Resolve a slug to its display name from a config list, falling back to the slug itself. */
function cfgLabel(items: CalendarConfigItem[], slug: string): string {
  return items.find((i) => i.slug === slug)?.name ?? slug
}

// ── Calendar Grid ─────────────────────────────────────────────────────────────

function getDaysInMonth(year: number, month: number) {
  return new Date(year, month + 1, 0).getDate()
}

function getFirstDayOfMonth(year: number, month: number) {
  return new Date(year, month, 1).getDay()
}

function toDateStr(year: number, month: number, day: number) {
  return `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

// ── Main Component ─────────────────────────────────────────────────────────────

export default function MarketingCalendar() {
  const qc = useQueryClient()
  const today = new Date()

  // Links such as /calendar?campaign=<id>&month=2026-11 open the calendar on that campaign and month.
  const [params] = useSearchParams()
  const linkedMonth = /^(\d{4})-(\d{2})$/.exec(params.get('month') ?? '')

  const [view, setView] = useState<'calendar' | 'list' | 'settings'>('calendar')
  const [year, setYear]   = useState(linkedMonth ? Number(linkedMonth[1]) : today.getFullYear())
  const [month, setMonth] = useState(linkedMonth ? Number(linkedMonth[2]) - 1 : today.getMonth())

  // Filter state
  const [filterStatus,   setFilterStatus]   = useState<ContentStatus | ''>('')
  const [filterFormat,   setFilterFormat]   = useState<string>('')
  const [filterCampaign, setFilterCampaign] = useState<string>(params.get('campaign') ?? '')
  const [filterApproval, setFilterApproval] = useState<ApprovalState | ''>('')

  // Modal state
  const [modalOpen, setModalOpen] = useState(false)
  const [editEntry, setEditEntry] = useState<CalendarEntry | null>(null)

  // Detail panel
  const [selected, setSelected] = useState<CalendarEntry | null>(null)

  // ── Data fetches ────────────────────────────────────────────────────────

  const { data: entries = [], isLoading, isError } = useQuery<PocketBaseCalendarEntry[]>({
    queryKey: ['calendar'],
    queryFn: listCalendarEntries,
  })
  const { data: formats = [] } = useQuery<PocketBaseCalendarConfig[]>({
    queryKey: ['cal-config', 'formats'],
    queryFn: () => listCalendarConfig('formats'),
  })
  const { data: pillars = [] } = useQuery<PocketBaseCalendarConfig[]>({
    queryKey: ['cal-config', 'pillars'],
    queryFn: () => listCalendarConfig('pillars'),
  })
  const { data: cfgPlatforms = [] } = useQuery<PocketBaseCalendarConfig[]>({
    queryKey: ['cal-config', 'platforms'],
    queryFn: () => listCalendarConfig('platforms'),
  })
  const { data: posts = [] } = useQuery<SocialPost[]>({
    queryKey: ['social-posts'],
    queryFn: listSocialPosts,
  })
  const { data: campaigns = [] } = useQuery<PocketBaseMarketingCampaign[]>({
    queryKey: ['campaigns'],
    queryFn: listMarketingCampaigns,
  })

  const deleteMutation = useMutation({
    mutationFn: deleteCalendarEntry,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['calendar'] })
      setSelected(null)
      toast.success('Entry deleted')
    },
  })

  const deletePostMutation = useMutation({
    mutationFn: (post: SocialPost) => deleteSocialPost(post.id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['social-posts'] })
      toast.success('Post deleted')
    },
    onError: () => toast.error('Could not delete the post'),
  })

  const [dragPost, setDragPost] = useState<SocialPost | null>(null)
  const [dropDate, setDropDate] = useState<string | null>(null)

  const movePostMutation = useMutation({
    mutationFn: ({ post, date }: { post: SocialPost; date: string }) => updateSocialPost(post.id, { publish_date: date }),
    onMutate: async ({ post, date }) => {
      await qc.cancelQueries({ queryKey: ['social-posts'] })
      const previous = qc.getQueryData<SocialPost[]>(['social-posts'])
      qc.setQueryData<SocialPost[]>(['social-posts'], (list) => list?.map((p) => (p.id === post.id ? { ...p, publish_date: date } : p)))
      return { previous }
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.previous) qc.setQueryData(['social-posts'], ctx.previous)
      toast.error('Could not move the post')
    },
    onSettled: () => qc.invalidateQueries({ queryKey: ['social-posts'] }),
  })

  const dropPost = (date: string) => {
    const post = dragPost
    setDragPost(null)
    setDropDate(null)
    if (!post) return
    const entryDate = entries.find((e) => String(e.id) === String(post.entry))?.publish_date
    if (date === postDate(post, entryDate)) return
    // Back on the entry's own day means "follow the entry" again.
    movePostMutation.mutate({ post, date: date === entryDate ? '' : date })
  }

  const postsByEntry = useMemo(() => {
    const map: Record<string, SocialPost[]> = {}
    for (const post of posts) (map[post.entry] ??= []).push(post)
    return map
  }, [posts])

  const approvalByEntry = useMemo(() => {
    const map: Record<string, ReturnType<typeof summarizeApproval>> = {}
    for (const [entryId, list] of Object.entries(postsByEntry)) map[entryId] = summarizeApproval(list.map((p) => p.status))
    return map
  }, [postsByEntry])

  const approvalCounts = useMemo(() => {
    const counts: Record<ApprovalState, number> = { pending: 0, approved: 0, changes: 0 }
    for (const post of posts) counts[approvalState(post.status)] += 1
    return counts
  }, [posts])

  // Apply filters
  const filtered = useMemo(() => {
    return entries.filter((e) => {
      if (filterApproval && approvalByEntry[String(e.id)]?.state !== filterApproval) return false
      if (filterStatus   && e.status           !== filterStatus)   return false
      if (filterFormat   && e.content_format   !== filterFormat)   return false
      if (filterCampaign && String(e.campaign_id ?? '') !== filterCampaign) return false
      return true
    })
  }, [entries, filterStatus, filterFormat, filterCampaign, filterApproval, approvalByEntry])

  // Group by date for calendar view
  // A post sits on its own date when it was moved, otherwise on its entry's.
  const byDate = useMemo(() => {
    const map: Record<string, DayItem[]> = {}
    const add = (date: string, item: DayItem) => { (map[date] ??= []).push(item) }
    for (const entry of filtered) {
      const entryPosts = postsByEntry[String(entry.id)] ?? []
      if (entryPosts.length === 0) {
        if (entry.publish_date) add(entry.publish_date, { key: String(entry.id), entry, post: null })
        continue
      }
      for (const post of entryPosts) {
        const date = postDate(post, entry.publish_date)
        if (date) add(date, { key: post.id, entry, post })
      }
    }
    return map
  }, [filtered, postsByEntry])

  const unscheduled = useMemo(() => filtered.filter((e) => !e.publish_date), [filtered])

  const prevMonth = () => {
    if (month === 0) { setMonth(11); setYear(y => y - 1) }
    else setMonth(m => m - 1)
  }
  const nextMonth = () => {
    if (month === 11) { setMonth(0); setYear(y => y + 1) }
    else setMonth(m => m + 1)
  }

  const openCreate = () => { setEditEntry(null); setModalOpen(true) }
  const openEdit   = (e: CalendarEntry) => { setEditEntry(e); setModalOpen(true) }

  // ── Calendar rendering ────────────────────────────────────────────────────

  const daysInMonth   = getDaysInMonth(year, month)
  const firstWeekday  = getFirstDayOfMonth(year, month)

  const calendarCells: (number | null)[] = [
    ...Array(firstWeekday).fill(null),
    ...Array.from({ length: daysInMonth }, (_, i) => i + 1),
  ]
  // Pad to full rows
  while (calendarCells.length % 7 !== 0) calendarCells.push(null)

  return (
    <div className="flex h-full min-h-0">
      {/* Main content */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between mb-5">
          <div>
            <h1 className="text-2xl font-bold">Marketing Calendar</h1>
            <p className="text-sm text-muted-foreground mt-0.5">
              {view !== 'settings' && (
                <>
                  {filtered.length} {filtered.length === 1 ? 'entry' : 'entries'}
                  {(filterStatus || filterFormat || filterCampaign || filterApproval) ? ' (filtered)' : ''}
                </>
              )}
              {view === 'settings' && 'Configure formats, pillars & platforms'}
            </p>
          </div>
          <div className="flex items-center gap-2">
            {/* View toggle */}
            <div className="flex items-center gap-0.5 rounded-md border border-border bg-muted p-0.5">
              <button
                onClick={() => setView('calendar')}
                className={`p-1.5 rounded transition-colors ${view === 'calendar' ? 'bg-card shadow-sm text-foreground' : 'text-muted-foreground hover:text-foreground'}`}
                title="Calendar view"
              >
                <CalendarDays size={15} />
              </button>
              <button
                onClick={() => setView('list')}
                className={`p-1.5 rounded transition-colors ${view === 'list' ? 'bg-card shadow-sm text-foreground' : 'text-muted-foreground hover:text-foreground'}`}
                title="List view"
              >
                <List size={15} />
              </button>
              <button
                onClick={() => setView('settings')}
                className={`p-1.5 rounded transition-colors ${view === 'settings' ? 'bg-card shadow-sm text-foreground' : 'text-muted-foreground hover:text-foreground'}`}
                title="Settings"
              >
                <Settings size={15} />
              </button>
            </div>
            {view !== 'settings' && (
              <button
                onClick={openCreate}
                className="button-primary flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition-colors"
              >
                <Plus size={15} />
                New entry
              </button>
            )}
          </div>
        </div>

        {/* Filters — hidden in settings view */}
        {view !== 'settings' && (
          <div className="flex flex-wrap items-center gap-3 mb-4">
            <select
              value={filterStatus}
              onChange={(e) => setFilterStatus(e.target.value as ContentStatus | '')}
              className="text-sm rounded-md border border-border bg-card px-3 py-1.5 text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
            >
              <option value="">All Statuses</option>
              {(Object.keys(STATUS_CONFIG) as ContentStatus[]).map((s) => (
                <option key={s} value={s}>{STATUS_CONFIG[s].label}</option>
              ))}
            </select>
            <select
              value={filterFormat}
              onChange={(e) => setFilterFormat(e.target.value)}
              className="text-sm rounded-md border border-border bg-card px-3 py-1.5 text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
            >
              <option value="">All Formats</option>
              {formats.filter((f) => f.is_active).map((f) => (
                <option key={f.slug} value={f.slug}>{f.name}</option>
              ))}
            </select>
            <select
              value={filterApproval}
              onChange={(e) => setFilterApproval(e.target.value as ApprovalState | '')}
              className="text-sm rounded-md border border-border bg-card px-3 py-1.5 text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
            >
              <option value="">All Approvals</option>
              {(Object.keys(APPROVAL_STYLE) as ApprovalState[]).map((a) => (
                <option key={a} value={a}>{APPROVAL_STYLE[a].label}</option>
              ))}
            </select>
            <select
              value={filterCampaign}
              onChange={(e) => setFilterCampaign(e.target.value)}
              className="text-sm rounded-md border border-border bg-card px-3 py-1.5 text-foreground focus:outline-none focus:ring-1 focus:ring-primary"
            >
              <option value="">All Campaigns</option>
              {campaigns.map((c) => (
                <option key={c.id} value={String(c.id)}>{c.name}</option>
              ))}
            </select>
            {(filterStatus || filterFormat || filterCampaign || filterApproval) && (
              <button
                onClick={() => { setFilterStatus(''); setFilterFormat(''); setFilterCampaign(''); setFilterApproval('') }}
                className="text-xs text-muted-foreground hover:text-destructive flex items-center gap-1"
              >
                <X size={12} /> Clear filters
              </button>
            )}
          </div>
        )}

        {isLoading ? (
          <div className="py-20 text-center text-sm text-muted-foreground">Loading…</div>
        ) : view === 'settings' ? (
          <CalendarSettings />
        ) : view === 'calendar' ? (
          <>
            {/* Approval summary and platform legend */}
            {posts.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
                <div className="flex flex-wrap items-center gap-2">
                  {(Object.keys(APPROVAL_STYLE) as ApprovalState[]).map((state) => {
                    const style = APPROVAL_STYLE[state]
                    const active = filterApproval === state
                    return (
                      <button
                        key={state}
                        onClick={() => setFilterApproval(active ? '' : state)}
                        className="flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium transition-colors"
                        style={{ backgroundColor: tint(style.color, active ? 28 : 12), border: `1px solid ${tint(style.color, active ? 80 : 35)}` }}
                      >
                        <style.Icon size={11} strokeWidth={3} style={{ color: style.color }} />
                        {approvalCounts[state]} {SUMMARY_LABEL[state]}
                      </button>
                    )
                  })}
                </div>
                <div className="flex items-center gap-3 text-[11px] text-muted-foreground">
                  {Object.entries(PLATFORM_STYLE).map(([slug, p]) => (
                    <span key={slug} className="flex items-center gap-1"><p.Icon size={11} style={{ color: p.color }} />{p.label}</span>
                  ))}
                  <span className="flex items-center gap-1"><span className="inline-block h-2.5 w-4 rounded-sm border border-dashed border-muted-foreground" /> awaiting</span>
                </div>
              </div>
            )}

            {/* Month navigator */}
            <div className="flex items-center gap-3 mb-3">
              <button onClick={prevMonth} className="p-1 rounded hover:bg-muted transition-colors">
                <ChevronLeft size={16} />
              </button>
              <span className="text-base font-semibold w-40 text-center">
                {MONTH_NAMES[month]} {year}
              </span>
              <button onClick={nextMonth} className="p-1 rounded hover:bg-muted transition-colors">
                <ChevronRight size={16} />
              </button>
              <button
                onClick={() => { setYear(today.getFullYear()); setMonth(today.getMonth()) }}
                className="ml-2 text-xs text-primary hover:underline"
              >
                Today
              </button>
            </div>

            {/* Calendar grid */}
            <div className="surface overflow-hidden flex-1">
              {/* Weekday headers */}
              <div className="grid grid-cols-7 border-b border-border">
                {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => (
                  <div key={d} className="px-2 py-2 text-xs font-medium text-muted-foreground text-center border-r last:border-r-0 border-border">
                    {d}
                  </div>
                ))}
              </div>
              {/* Day cells */}
              <div className="grid grid-cols-7">
                {calendarCells.map((day, idx) => {
                  const dateStr = day ? toDateStr(year, month, day) : ''
                  const dayItems = day ? (byDate[dateStr] ?? []) : []
                  const isToday =
                    day === today.getDate() &&
                    month === today.getMonth() &&
                    year === today.getFullYear()

                  return (
                    <div
                      key={idx}
                      onDragOver={day && dragPost ? (e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; if (dropDate !== dateStr) setDropDate(dateStr) } : undefined}
                      onDragLeave={day && dragPost ? (e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setDropDate((d) => (d === dateStr ? null : d)) } : undefined}
                      onDrop={day && dragPost ? (e) => { e.preventDefault(); dropPost(dateStr) } : undefined}
                      className={`min-h-[110px] border-r border-b last:border-r-0 border-border p-1.5 ${
                        day ? 'bg-card hover:bg-muted/40 transition-colors' : 'bg-background/40'
                      } ${dropDate === dateStr ? 'ring-2 ring-inset ring-primary bg-primary/10' : ''}`}
                    >
                      {day && (
                        <>
                          <div className={`text-xs font-medium mb-1 w-6 h-6 flex items-center justify-center rounded-full ${
                            isToday ? 'bg-primary text-primary-foreground' : 'text-muted-foreground'
                          }`}>
                            {day}
                          </div>
                          <DayItems
                            items={dayItems}
                            selectedId={selected?.id}
                            onDragPost={(post) => { setDragPost(post); if (!post) setDropDate(null) }}
                            onSelect={(entry) => setSelected(entry === selected ? null : entry)}
                          />
                        </>
                      )}
                    </div>
                  )
                })}
              </div>
            </div>

            {/* Unscheduled backlog */}
            {unscheduled.length > 0 && (
              <div className="mt-4">
                <div className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-2">
                  Backlog / Unscheduled ({unscheduled.length})
                </div>
                <div className="surface overflow-hidden">
                  <div className="divide-y divide-border">
                    {unscheduled.map((entry) => (
                      <EntryRow
                        key={entry.id}
                        entry={entry}
                        formats={formats}
                        selected={selected?.id === entry.id}
                        onSelect={() => setSelected(entry === selected ? null : entry)}
                        onEdit={() => openEdit(entry)}
                        onDelete={() => deleteMutation.mutate(entry.id)}
                      />
                    ))}
                  </div>
                </div>
              </div>
            )}
          </>
        ) : isError ? (
          <div role="alert" className="surface py-16 text-center text-sm text-destructive">
            Unable to load the marketing calendar from PocketBase.
          </div>
        ) : (
          /* ── List view ──────────────────────────────────────────────────── */
          <div className="surface overflow-hidden">
            {filtered.length === 0 ? (
              <div className="py-16 text-center text-sm text-muted-foreground">
                No entries yet.{' '}
                <button onClick={openCreate} className="text-primary hover:underline">Create one</button>
              </div>
            ) : (
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs text-muted-foreground border-b border-border">
                    <th className="px-5 py-3 font-medium">Title</th>
                    <th className="px-5 py-3 font-medium">Date</th>
                    <th className="px-5 py-3 font-medium">Format</th>
                    <th className="px-5 py-3 font-medium">Status</th>
                    <th className="px-5 py-3 font-medium">Approval</th>
                    <th className="px-5 py-3 font-medium">Pillar</th>
                    <th className="px-5 py-3 font-medium">Assigned</th>
                    <th className="px-5 py-3 font-medium">Progress</th>
                    <th className="px-5 py-3 font-medium">Campaign</th>
                    <th className="px-5 py-3 font-medium w-20"></th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((entry) => (
                    <tr
                      key={entry.id}
                      className={`border-b last:border-0 border-border table-row-hover cursor-pointer ${selected?.id === entry.id ? 'bg-muted/60' : ''}`}
                      onClick={() => setSelected(entry === selected ? null : entry)}
                    >
                      <td className="px-5 py-3 font-medium max-w-xs truncate">{entry.title}</td>
                      <td className="px-5 py-3 text-muted-foreground text-xs whitespace-nowrap">
                        {entry.publish_date ? new Date(entry.publish_date + 'T00:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : <span className="italic">Unscheduled</span>}
                      </td>
                      <td className="px-5 py-3">
                        <span className="text-xs chip-secondary px-2 py-0.5 rounded-full font-medium">
                          {cfgLabel(formats, entry.content_format)}
                        </span>
                      </td>
                      <td className="px-5 py-3">
                        <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${STATUS_CONFIG[entry.status].cls}`}>
                          {STATUS_CONFIG[entry.status].label}
                        </span>
                      </td>
                      <td className="px-5 py-3"><ApprovalBadge summary={approvalByEntry[String(entry.id)]} /></td>
                      <td className="px-5 py-3 text-xs text-muted-foreground max-w-[140px] truncate">
                        {entry.content_pillar ? cfgLabel(pillars, entry.content_pillar) : '—'}
                      </td>
                      <td className="px-5 py-3 text-xs text-muted-foreground">
                        {entry.assigned_to ?? '—'}
                      </td>
                      <td className="px-5 py-3">
                        {entry.progress != null ? (
                          <div className="flex items-center gap-2">
                            <div className="w-16 h-1.5 bg-muted rounded-full overflow-hidden">
                              <div
                                className="h-full bg-primary rounded-full transition-all"
                                style={{ width: `${entry.progress}%` }}
                              />
                            </div>
                            <span className="text-[10px] text-muted-foreground">{entry.progress}%</span>
                          </div>
                        ) : '—'}
                      </td>
                      <td className="px-5 py-3 text-xs text-muted-foreground max-w-[120px] truncate">
                        {entry.campaign_name ?? '—'}
                      </td>
                      <td className="px-5 py-3">
                        <div className="flex items-center gap-2" onClick={(e) => e.stopPropagation()}>
                          <button onClick={() => openEdit(entry)} className="text-muted-foreground hover:text-primary transition-colors">
                            <Pencil size={13} />
                          </button>
                          <button onClick={() => {
                            confirmToast({ message: `Delete entry "${entry.title}"?`, onConfirm: () => deleteMutation.mutate(entry.id) })
                          }} className="text-muted-foreground hover:text-destructive transition-colors">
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
        )}
      </div>

      {/* Detail panel */}
      {selected && (
        <EntryDetailPanel
          entry={selected}
          posts={postsByEntry[String(selected.id)] ?? []}
          formats={formats}
          pillars={pillars}
          cfgPlatforms={cfgPlatforms}
          onClose={() => setSelected(null)}
          onEdit={() => openEdit(selected)}
          onDelete={() => {
            const count = (postsByEntry[String(selected.id)] ?? []).length
            confirmToast({
              message: count > 0 ? `Delete entry "${selected.title}" and its ${count} post${count === 1 ? '' : 's'}?` : `Delete entry "${selected.title}"?`,
              onConfirm: () => deleteMutation.mutate(selected.id),
            })
          }}
          onDeletePost={(post) => confirmToast({
            message: `Delete the ${PLATFORM_STYLE[post.platform]?.label ?? post.platform} post? The rest of the entry stays.`,
            onConfirm: () => deletePostMutation.mutate(post),
          })}
        />
      )}

      {/* Create / edit modal */}
      {modalOpen && (
        <CalendarEntryModal
          entry={editEntry}
          onClose={() => setModalOpen(false)}
          onSaved={() => {
            setModalOpen(false)
            qc.invalidateQueries({ queryKey: ['calendar'] })
          }}
        />
      )}
    </div>
  )
}

// ── EntryRow (used in backlog) ─────────────────────────────────────────────────

function EntryRow({
  entry, selected, onSelect, onEdit, onDelete, formats,
}: {
  entry: CalendarEntry
  selected: boolean
  onSelect: () => void
  onEdit: () => void
  onDelete: () => void
  formats: CalendarConfigItem[]
}) {
  return (
    <div
      className={`flex items-center justify-between px-4 py-2.5 cursor-pointer transition-colors ${selected ? 'bg-muted/60' : 'hover:bg-muted/30'}`}
      onClick={onSelect}
    >
      <div className="flex items-center gap-3 min-w-0">
        <span className={`text-[10px] px-2 py-0.5 rounded-full font-medium shrink-0 ${STATUS_CONFIG[entry.status].cls}`}>
          {STATUS_CONFIG[entry.status].label}
        </span>
        <span className="text-sm font-medium truncate">{entry.title}</span>
        <span className="text-xs text-muted-foreground hidden sm:inline">{cfgLabel(formats, entry.content_format)}</span>
      </div>
      <div className="flex items-center gap-2 shrink-0" onClick={(e) => e.stopPropagation()}>
        <button onClick={onEdit} className="text-muted-foreground hover:text-primary transition-colors">
          <Pencil size={13} />
        </button>
        <button onClick={() => confirmToast({ message: `Delete entry "${entry.title}"?`, onConfirm: () => onDelete() })} className="text-muted-foreground hover:text-destructive transition-colors">
          <Trash2 size={13} />
        </button>
      </div>
    </div>
  )
}

// ── Entry overlay ─────────────────────────────────────────────────────────────

function EntryDetailPanel({
  entry, posts, onClose, onEdit, onDelete, onDeletePost, formats, pillars, cfgPlatforms,
}: {
  entry: CalendarEntry
  posts: SocialPost[]
  onClose: () => void
  onEdit: () => void
  onDelete: () => void
  onDeletePost: (post: SocialPost) => void
  formats: CalendarConfigItem[]
  pillars: CalendarConfigItem[]
  cfgPlatforms: CalendarConfigItem[]
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const summary = summarizeApproval(posts.map((p) => p.status))
  const hasPosts = posts.length > 0

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/50 p-4 backdrop-blur-md sm:p-8" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={entry.title}
        onClick={(e) => e.stopPropagation()}
        className={`surface flex max-h-[90vh] w-full flex-col overflow-hidden shadow-2xl ${hasPosts ? 'max-w-5xl' : 'max-w-xl'}`}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-border px-6 py-5">
          <div className="min-w-0">
            <div className="text-xs text-muted-foreground">
              {entry.publish_date
                ? new Date(entry.publish_date + 'T00:00:00').toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
                : 'Unscheduled'}
              {entry.campaign_name && <> · {entry.campaign_name}</>}
            </div>
            <h2 className="mt-1 text-xl font-bold leading-snug">{entry.title}</h2>
            <div className="mt-2 flex flex-wrap gap-1.5">
              <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${STATUS_CONFIG[entry.status].cls}`}>{STATUS_CONFIG[entry.status].label}</span>
              <span className="text-xs chip-secondary px-2 py-0.5 rounded-full font-medium">{cfgLabel(formats, entry.content_format)}</span>
              {entry.content_pillar && <span className="text-xs chip-muted px-2 py-0.5 rounded-full">{cfgLabel(pillars, entry.content_pillar)}</span>}
              <ApprovalBadge summary={summary ?? undefined} />
            </div>
          </div>
          <button onClick={onClose} aria-label="Close" className="rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground">
            <X size={18} />
          </button>
        </div>

        {/* Body */}
        <div className={`flex-1 overflow-y-auto ${hasPosts ? 'grid gap-6 p-6 lg:grid-cols-[minmax(0,1fr)_16rem]' : 'p-6'}`}>
          {hasPosts && (
            <div className="min-w-0">
              <div className="mb-3 text-xs font-semibold uppercase tracking-wider text-muted-foreground">Posts · {posts.length}</div>
              <EntryPostsSection entry={entry} posts={posts} onDeletePost={onDeletePost} />
            </div>
          )}

          <div className={`flex flex-col gap-4 ${hasPosts ? 'lg:border-l lg:border-border lg:pl-6' : ''}`}>
            {entry.description && (
              <DetailRow label="About">
                <span className="text-sm leading-relaxed whitespace-pre-wrap">{entry.description}</span>
              </DetailRow>
            )}
            {entry.progress != null && !hasPosts && (
              <div>
                <div className="flex justify-between text-xs text-muted-foreground mb-1"><span>Progress</span><span>{entry.progress}%</span></div>
                <div className="h-2 bg-muted rounded-full overflow-hidden"><div className="h-full bg-primary rounded-full" style={{ width: `${entry.progress}%` }} /></div>
              </div>
            )}
            {entry.assigned_to && <DetailRow label="Assigned To">{entry.assigned_to}</DetailRow>}
            {!hasPosts && entry.platforms && entry.platforms.length > 0 && (
              <div>
                <div className="text-xs text-muted-foreground mb-1">Platforms</div>
                <div className="flex flex-wrap gap-1">
                  {entry.platforms.map((p) => <span key={p} className="text-[11px] chip-muted px-2 py-0.5 rounded-full">{cfgLabel(cfgPlatforms, p)}</span>)}
                </div>
              </div>
            )}
            {entry.caption && (
              <DetailRow label="Caption"><span className="text-xs leading-relaxed whitespace-pre-wrap">{entry.caption}</span></DetailRow>
            )}
            {entry.reference_link && (
              <DetailRow label="Reference Link">
                <a href={entry.reference_link} target="_blank" rel="noopener noreferrer" className="text-xs text-primary hover:underline flex items-center gap-1 truncate">
                  {entry.reference_link} <ExternalLink size={10} className="shrink-0" />
                </a>
              </DetailRow>
            )}
            {entry.execution_notes && (
              <DetailRow label="Notes"><span className="text-xs leading-relaxed whitespace-pre-wrap">{entry.execution_notes}</span></DetailRow>
            )}
            {entry.tags && entry.tags.length > 0 && (
              <div>
                <div className="text-xs text-muted-foreground mb-1">Tags</div>
                <div className="flex flex-wrap gap-1">{entry.tags.map((t) => <span key={t} className="text-[11px] chip-primary px-2 py-0.5 rounded-full">{t}</span>)}</div>
              </div>
            )}
            {entry.created_by && <div className="text-xs text-muted-foreground">Created by {entry.created_by}</div>}
          </div>
        </div>

        {/* Footer */}
        <div className="flex justify-end gap-2 border-t border-border px-6 py-3">
          <button onClick={onDelete} className="rounded-md px-3 py-1.5 text-xs font-medium text-destructive hover:bg-destructive/10">{hasPosts ? 'Delete entry & all posts' : 'Delete entry'}</button>
          <button onClick={onEdit} className="button-secondary rounded-md px-3 py-1.5 text-xs font-medium">Edit entry</button>
        </div>
      </div>
    </div>
  )
}

function DetailRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="text-xs text-muted-foreground mb-0.5">{label}</div>
      <div className="text-sm text-foreground">{children}</div>
    </div>
  )
}

// ── Day cell items ────────────────────────────────────────────────────────────

const MAX_CHIPS_PER_DAY = 4

export type DayItem = { key: string; entry: CalendarEntry; post: SocialPost | null }

/** Only posts that are not yet scheduled or live can change day; those two carry a publish time. */
const canMovePost = (post: SocialPost) => post.status !== 'scheduled' && post.status !== 'published'

/** Posts show as platform-coloured chips; entries with no posts keep the plain status chip. */
function DayItems({ items, selectedId, onSelect, onDragPost }: {
  items: DayItem[]
  selectedId?: string | number
  onSelect: (entry: CalendarEntry) => void
  onDragPost: (post: SocialPost | null) => void
}) {
  return (
    <div className="space-y-0.5">
      {items.slice(0, MAX_CHIPS_PER_DAY).map(({ key, entry, post }) =>
        post ? (
          <PostChip
            key={key}
            post={post}
            title={entry.title}
            selected={selectedId === entry.id}
            onClick={() => onSelect(entry)}
            draggable={canMovePost(post)}
            onDragStart={() => onDragPost(post)}
            onDragEnd={() => onDragPost(null)}
          />
        ) : (
          <button
            key={key}
            onClick={() => onSelect(entry)}
            className={`w-full text-left text-[10px] leading-tight rounded px-1 py-0.5 truncate font-medium transition-colors ${STATUS_CONFIG[entry.status].cls} ${selectedId === entry.id ? 'ring-1 ring-primary' : ''}`}
          >
            {entry.title}
          </button>
        ),
      )}
      {items.length > MAX_CHIPS_PER_DAY && (
        <div className="text-[10px] text-muted-foreground px-1">+{items.length - MAX_CHIPS_PER_DAY} more</div>
      )}
    </div>
  )
}

function ApprovalBadge({ summary }: { summary?: ReturnType<typeof summarizeApproval> }) {
  if (!summary) return <span className="text-xs text-muted-foreground">—</span>
  const style = APPROVAL_STYLE[summary.state]
  return (
    <span className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium" style={{ backgroundColor: tint(style.color, 18), color: style.color }}>
      <style.Icon size={10} strokeWidth={3} /> {summary.approved}/{summary.total} approved
    </span>
  )
}
