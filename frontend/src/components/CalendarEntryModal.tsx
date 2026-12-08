import { useState, useEffect, useMemo } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { X, ExternalLink } from 'lucide-react'
import { isAxiosError } from 'axios'
import toast from 'react-hot-toast'
import { createCalendarEntry, listCalendarConfig, listMarketingCampaigns, updateCalendarEntry, type PocketBaseCalendarConfig, type PocketBaseMarketingCampaign } from '../api/calendar'
import type {
  CalendarEntry,
  ContentStatus,
} from '../types'

const CONTENT_STATUSES: { value: ContentStatus; label: string }[] = [
  { value: 'idea',        label: 'Idea' },
  { value: 'in_progress', label: 'In Progress' },
  { value: 'review',      label: 'Review' },
  { value: 'scheduled',   label: 'Scheduled' },
  { value: 'published',   label: 'Published' },
  { value: 'on_hold',     label: 'On Hold' },
  { value: 'cancelled',   label: 'Cancelled' },
]

interface Props {
  entry: CalendarEntry | null
  onClose: () => void
  onSaved: () => void
}

interface FormState {
  title: string
  caption: string
  description: string
  publish_date: string
  content_format: string
  status: ContentStatus
  content_pillar: string
  platforms: string[]
  execution_notes: string
  reference_link: string
  assigned_to: string
  progress: number
  campaign_id: string
  tags: string
}

const BLANK: FormState = {
  title: '',
  caption: '',
  description: '',
  publish_date: '',
  content_format: 'other',
  status: 'idea',
  content_pillar: '',
  platforms: [],
  execution_notes: '',
  reference_link: '',
  assigned_to: '',
  progress: 0,
  campaign_id: '',
  tags: '',
}

export default function CalendarEntryModal({ entry, onClose, onSaved }: Props) {
  const isEdit = entry !== null

  const [form, setForm] = useState<FormState>(() => {
    if (!entry) return BLANK
    return {
      title:           entry.title,
      caption:         entry.caption ?? '',
      description:     entry.description ?? '',
      publish_date:    entry.publish_date ?? '',
      content_format:  entry.content_format,
      status:          entry.status,
      content_pillar:  entry.content_pillar ?? '',
      platforms:       entry.platforms ?? [],
      execution_notes: entry.execution_notes ?? '',
      reference_link:  entry.reference_link ?? '',
      assigned_to:     entry.assigned_to ?? '',
      progress:        entry.progress ?? 0,
      campaign_id:     entry.campaign_id ? String(entry.campaign_id) : '',
      tags:            (entry.tags ?? []).join(', '),
    }
  })

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  // ── Config fetches ───────────────────────────────────────────────────────
  const { data: formats = [] } = useQuery<PocketBaseCalendarConfig[]>({
    queryKey: ['cal-config', 'formats'],
    queryFn: () => listCalendarConfig('formats'),
  })
  const { data: pillars = [] } = useQuery<PocketBaseCalendarConfig[]>({
    queryKey: ['cal-config', 'pillars'],
    queryFn: () => listCalendarConfig('pillars'),
  })
  const { data: platforms = [] } = useQuery<PocketBaseCalendarConfig[]>({
    queryKey: ['cal-config', 'platforms'],
    queryFn: () => listCalendarConfig('platforms'),
  })
  const { data: tagOptions = [] } = useQuery<PocketBaseCalendarConfig[]>({
    queryKey: ['cal-config', 'tags'],
    queryFn: () => listCalendarConfig('tags'),
  })

  const activeTagOptions = tagOptions.filter((t) => t.is_active)
  const { data: campaigns = [] } = useQuery<PocketBaseMarketingCampaign[]>({
    queryKey: ['campaigns'],
    queryFn: listMarketingCampaigns,
  })

  const activeFormats   = formats.filter((f) => f.is_active)
  const activePillars   = pillars.filter((p) => p.is_active)
  const activePlatforms = platforms.filter((p) => p.is_active)

  // ── Form helpers ─────────────────────────────────────────────────────────
  const set = (field: keyof FormState, value: unknown) =>
    setForm((f) => ({ ...f, [field]: value }))

  const togglePlatform = (slug: string) =>
    set(
      'platforms',
      form.platforms.includes(slug)
        ? form.platforms.filter((x) => x !== slug)
        : [...form.platforms, slug],
    )

  const selectedTags: string[] = useMemo(
    () => form.tags.split(',').map((t) => t.trim()).filter(Boolean),
    [form.tags],
  )

  const toggleTag = (slug: string) => {
    const next = selectedTags.includes(slug)
      ? selectedTags.filter((x) => x !== slug)
      : [...selectedTags, slug]
    set('tags', next.join(', '))
  }

  const payload = () => ({
    title:           form.title.trim(),
    caption:         form.caption.trim(),
    description:     form.description.trim(),
    publish_date:    form.publish_date,
    content_format:  form.content_format,
    status:          form.status,
    content_pillar:  form.content_pillar,
    platforms:       form.platforms.join(','),
    execution_notes: form.execution_notes.trim(),
    reference_link:  form.reference_link.trim(),
    assigned_to:     form.assigned_to.trim(),
    progress:        form.progress,
    campaign:        form.campaign_id,
    tags:            form.tags.split(',').map((t) => t.trim()).filter(Boolean).join(','),
    updated:      new Date().toISOString(),
  })

  const saveMutation = useMutation({
    mutationFn: () =>
      isEdit
        ? updateCalendarEntry(entry!.id, payload())
        : createCalendarEntry({ ...payload(), created: new Date().toISOString() }),
    onSuccess: () => {
      toast.success(isEdit ? 'Entry updated' : 'Entry created')
      onSaved()
    },
    onError: (error) => toast.error((isAxiosError(error) && error.response?.data?.message) || 'Failed to save entry'),
  })

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!form.title.trim()) { toast.error('Title is required'); return }
    if (!form.campaign_id) { toast.error('Campaign is required'); return }
    saveMutation.mutate()
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm">
      <div className="relative w-full max-w-2xl bg-card border border-border rounded-xl shadow-xl mx-4 max-h-[92vh] flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-border shrink-0">
          <h2 className="text-base font-semibold">
            {isEdit ? 'Edit Calendar Entry' : 'New Calendar Entry'}
          </h2>
          <button onClick={onClose} className="text-muted-foreground hover:text-foreground transition-colors">
            <X size={16} />
          </button>
        </div>

        {/* Body */}
        <form onSubmit={handleSubmit} className="overflow-y-auto px-6 py-5 flex-1">
          <div className="grid grid-cols-2 gap-x-5 gap-y-4">

            {/* Title — full width */}
            <div className="col-span-2">
              <label className="block text-xs font-medium text-muted-foreground mb-1">Title *</label>
              <input
                type="text"
                value={form.title}
                onChange={(e) => set('title', e.target.value)}
                placeholder="e.g. Carousel – Guess the Material"
                className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-primary"
              />
            </div>

            {/* Caption — full width */}
            <div className="col-span-2">
              <label className="block text-xs font-medium text-muted-foreground mb-1">Caption</label>
              <textarea
                value={form.caption}
                onChange={(e) => set('caption', e.target.value)}
                rows={2}
                placeholder="Post caption / copy for this content piece…"
                className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-primary resize-none"
              />
            </div>

            {/* Publish date */}
            <div>
              <label className="block text-xs font-medium text-muted-foreground mb-1">Publish Date</label>
              <input
                type="date"
                value={form.publish_date}
                onChange={(e) => set('publish_date', e.target.value)}
                className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-primary"
              />
            </div>

            {/* Status */}
            <div>
              <label className="block text-xs font-medium text-muted-foreground mb-1">Status</label>
              <select
                value={form.status}
                onChange={(e) => set('status', e.target.value as ContentStatus)}
                className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-primary"
              >
                {CONTENT_STATUSES.map((s) => (
                  <option key={s.value} value={s.value}>{s.label}</option>
                ))}
              </select>
            </div>

            {/* Format */}
            <div>
              <label className="block text-xs font-medium text-muted-foreground mb-1">Content Format</label>
              <select
                value={form.content_format}
                onChange={(e) => set('content_format', e.target.value)}
                className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-primary"
              >
                {activeFormats.map((f) => (
                  <option key={f.slug} value={f.slug}>{f.name}</option>
                ))}
                {activeFormats.length === 0 && <option value="other">Other</option>}
              </select>
            </div>

            {/* Content Pillar */}
            <div>
              <label className="block text-xs font-medium text-muted-foreground mb-1">Content Pillar</label>
              <select
                value={form.content_pillar}
                onChange={(e) => set('content_pillar', e.target.value)}
                className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-primary"
              >
                <option value="">None</option>
                {activePillars.map((p) => (
                  <option key={p.slug} value={p.slug}>{p.name}</option>
                ))}
              </select>
            </div>

            {/* Campaign */}
            <div>
              <label className="block text-xs font-medium text-muted-foreground mb-1">Campaign *</label>
              <select
                value={form.campaign_id}
                onChange={(e) => set('campaign_id', e.target.value)}
                className={`w-full rounded-md border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-primary ${!form.campaign_id ? 'border-destructive' : 'border-border'}`}
              >
                <option value="" disabled>Select a campaign *</option>
                {campaigns.map((c) => (
                  <option key={c.id} value={String(c.id)}>{c.name}</option>
                ))}
              </select>
            </div>

            {/* Assigned to */}
            <div>
              <label className="block text-xs font-medium text-muted-foreground mb-1">Assigned To</label>
              <input
                type="text"
                value={form.assigned_to}
                onChange={(e) => set('assigned_to', e.target.value)}
                placeholder="Name or team member"
                className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-primary"
              />
            </div>

            {/* Progress — full width */}
            <div className="col-span-2">
              <label className="block text-xs font-medium text-muted-foreground mb-1">
                Progress
                <span className="ml-2 font-normal text-foreground">{form.progress}%</span>
              </label>
              <input
                type="range"
                min={0}
                max={100}
                step={5}
                value={form.progress}
                onChange={(e) => set('progress', parseInt(e.target.value, 10))}
                className="w-full accent-primary"
              />
              <div className="flex justify-between text-[10px] text-muted-foreground mt-0.5">
                <span>0%</span>
                <span>50%</span>
                <span>100%</span>
              </div>
            </div>

            {/* Platforms — full width */}
            <div className="col-span-2">
              <label className="block text-xs font-medium text-muted-foreground mb-1.5">Platforms</label>
              <div className="flex flex-wrap gap-2">
                {activePlatforms.map((p) => {
                  const active = form.platforms.includes(p.slug)
                  return (
                    <button
                      key={p.slug}
                      type="button"
                      onClick={() => togglePlatform(p.slug)}
                      className={`text-xs px-2.5 py-1 rounded-full border transition-colors font-medium ${
                        active
                          ? 'border-primary bg-primary/10 text-primary'
                          : 'border-border text-muted-foreground hover:border-primary/50'
                      }`}
                    >
                      {p.name}
                    </button>
                  )
                })}
                {activePlatforms.length === 0 && (
                  <span className="text-xs text-muted-foreground italic">Configure platforms in Settings tab</span>
                )}
              </div>
            </div>

            {/* Reference link — full width */}
            <div className="col-span-2">
              <label className="block text-xs font-medium text-muted-foreground mb-1 flex items-center gap-1">
                Reference Link <ExternalLink size={11} className="text-muted-foreground" />
              </label>
              <input
                type="url"
                value={form.reference_link}
                onChange={(e) => set('reference_link', e.target.value)}
                placeholder="https://docs.example.com/brief"
                className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-primary"
              />
            </div>

            {/* Description — full width */}
            <div className="col-span-2">
              <label className="block text-xs font-medium text-muted-foreground mb-1">Description</label>
              <textarea
                value={form.description}
                onChange={(e) => set('description', e.target.value)}
                rows={2}
                placeholder="Brief description of the content idea…"
                className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-primary resize-none"
              />
            </div>

            {/* Execution notes — full width */}
            <div className="col-span-2">
              <label className="block text-xs font-medium text-muted-foreground mb-1">Execution Notes</label>
              <textarea
                value={form.execution_notes}
                onChange={(e) => set('execution_notes', e.target.value)}
                rows={2}
                placeholder="Storyboard, shooting notes, copy outline…"
                className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-primary resize-none"
              />
            </div>

            {/* Tags — full width */}
            <div className="col-span-2">
              <label className="block text-xs font-medium text-muted-foreground mb-1.5">Tags</label>
              {activeTagOptions.length > 0 ? (
                <div className="flex flex-wrap gap-2">
                  {activeTagOptions.map((t) => {
                    const active = selectedTags.includes(t.slug)
                    return (
                      <button
                        key={t.slug}
                        type="button"
                        onClick={() => toggleTag(t.slug)}
                        className={`text-xs px-2.5 py-1 rounded-full border transition-colors font-medium ${
                          active
                            ? 'border-primary bg-primary/10 text-primary'
                            : 'border-border text-muted-foreground hover:border-primary/50'
                        }`}
                      >
                        {t.name}
                      </button>
                    )
                  })}
                </div>
              ) : (
                <input
                  type="text"
                  value={form.tags}
                  onChange={(e) => set('tags', e.target.value)}
                  placeholder="Comma-separated: brand, 3d, launch"
                  className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-primary"
                />
              )}
            </div>

          </div>
        </form>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2 px-6 py-4 border-t border-border shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-sm font-medium rounded-md border border-border text-muted-foreground hover:bg-muted transition-colors"
          >
            Cancel
          </button>
          <button
            onClick={handleSubmit}
            disabled={saveMutation.isPending}
            className="button-primary px-4 py-2 text-sm font-medium rounded-md transition-colors disabled:opacity-50"
          >
            {saveMutation.isPending ? 'Saving…' : isEdit ? 'Save Changes' : 'Create Entry'}
          </button>
        </div>
      </div>
    </div>
  )
}

