import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Plus, X, Pencil, Trash2, CalendarRange, ListChecks } from 'lucide-react'
import toast from 'react-hot-toast'
import { listMarketingCampaigns } from '../api/calendar'
import { createRecord, deleteRecord, updateRecord } from '../api/records'
import type { Campaign, CampaignStatus } from '../types'
import { confirmToast } from '../lib/confirmToast'

const STATUS_CONFIG: Record<CampaignStatus, { label: string; cls: string }> = {
  planning:  { label: 'Planning',  cls: 'bg-muted text-muted-foreground' },
  active:    { label: 'Active',    cls: 'chip-primary' },
  paused:    { label: 'Paused',    cls: 'chip-secondary' },
  completed: { label: 'Completed', cls: 'chip-accent' },
  cancelled: { label: 'Cancelled', cls: 'chip-destructive' },
}

const BLANK = {
  name: '',
  description: '',
  start_date: '',
  end_date: '',
  objective: '',
  purpose: '',
  expected_outputs: '',
  status: 'planning' as CampaignStatus,
}

export default function Campaigns() {
  const qc = useQueryClient()
  const navigate = useNavigate()
  const [modalOpen, setModalOpen] = useState(false)
  const [editCampaign, setEditCampaign] = useState<Campaign | null>(null)
  const [selected, setSelected] = useState<Campaign | null>(null)

  const { data: campaigns = [], isLoading, isError } = useQuery<Campaign[]>({
    queryKey: ['campaigns'],
    queryFn: listMarketingCampaigns,
  })

  const deleteMutation = useMutation({
    mutationFn: (id: string | number) => deleteRecord('marketing_campaigns', id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['campaigns'] })
      setSelected(null)
      toast.success('Campaign deleted')
    },
  })

  const openCreate = () => { setEditCampaign(null); setModalOpen(true) }
  const openEdit   = (c: Campaign) => { setEditCampaign(c); setModalOpen(true) }

  return (
    <div className="flex h-full min-h-0 gap-4">
      {/* Main */}
      <div className="flex-1 min-w-0">
        <div className="flex items-center justify-between mb-6">
          <div>
            <h1 className="text-2xl font-bold">Campaigns</h1>
            <p className="text-sm text-muted-foreground mt-0.5">
              Strategic marketing campaigns — {campaigns.length} total
            </p>
          </div>
          <button
            onClick={openCreate}
            className="button-primary flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition-colors"
          >
            <Plus size={15} />
            New campaign
          </button>
        </div>

        {isLoading ? (
          <div className="py-20 text-center text-sm text-muted-foreground">Loading…</div>
        ) : isError ? (
          <div role="alert" className="surface py-16 text-center text-sm text-destructive">
            Unable to load marketing campaigns from PocketBase.
          </div>
        ) : campaigns.length === 0 ? (
          <div className="surface py-20 text-center">
            <CalendarRange size={32} className="mx-auto text-muted-foreground mb-3" />
            <p className="text-sm font-medium text-foreground">No campaigns yet</p>
            <p className="text-xs text-muted-foreground mt-1 mb-4">
              Campaigns group your marketing activities under a shared objective and timeline.
            </p>
            <button onClick={openCreate} className="button-primary rounded-lg px-4 py-2 text-sm font-medium">
              Create your first campaign
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            {campaigns.map((c) => (
              <div
                key={c.id}
                onClick={() => setSelected(c === selected ? null : c)}
                className={`surface p-5 cursor-pointer transition-colors ${
                  selected?.id === c.id ? 'ring-1 ring-primary' : 'hover:bg-muted/30'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2.5 mb-1">
                      <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${STATUS_CONFIG[c.status].cls}`}>
                        {STATUS_CONFIG[c.status].label}
                      </span>
                      {(c.start_date || c.end_date) && (
                        <span className="text-xs text-muted-foreground flex items-center gap-1">
                          <CalendarRange size={11} />
                          {c.start_date ? new Date(c.start_date + 'T00:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : '?'}
                          {' — '}
                          {c.end_date ? new Date(c.end_date + 'T00:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : 'ongoing'}
                        </span>
                      )}
                    </div>
                    <h2 className="font-semibold text-sm text-foreground">{c.name}</h2>
                    {c.description && (
                      <p className="text-xs text-muted-foreground mt-0.5 line-clamp-2">{c.description}</p>
                    )}
                    {c.objective && (
                      <p className="text-xs text-muted-foreground mt-1.5">
                        <span className="font-medium text-foreground/70">Objective: </span>{c.objective}
                      </p>
                    )}
                  </div>
                  <div className="flex items-center gap-2 shrink-0" onClick={(e) => e.stopPropagation()}>
                    <button
                      onClick={() => navigate(`/campaigns/${c.id}/workflow`)}
                      title="Open campaign workflow"
                      className="flex items-center gap-1 text-xs font-medium text-primary hover:underline"
                    >
                      <ListChecks size={13} /> Workflow
                    </button>
                    <button onClick={() => openEdit(c)} className="text-muted-foreground hover:text-primary transition-colors">
                      <Pencil size={13} />
                    </button>
                    <button onClick={() => {
                      confirmToast({ message: `Delete campaign "${c.name}"?`, onConfirm: () => deleteMutation.mutate(c.id) })
                    }} className="text-muted-foreground hover:text-destructive transition-colors">
                      <Trash2 size={13} />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Detail panel */}
      {selected && (
        <CampaignDetailPanel
          campaign={selected}
          onClose={() => setSelected(null)}
          onEdit={() => openEdit(selected)}
          onWorkflow={() => navigate(`/campaigns/${selected.id}/workflow`)}
          onDelete={() => {
            confirmToast({ message: `Delete campaign "${selected.name}"?`, onConfirm: () => deleteMutation.mutate(selected.id) })
          }}
        />
      )}

      {modalOpen && (
        <CampaignModal
          campaign={editCampaign}
          onClose={() => setModalOpen(false)}
          onSaved={(created) => {
            setModalOpen(false)
            qc.invalidateQueries({ queryKey: ['campaigns'] })
            if (created) navigate(`/campaigns/${created.id}/workflow`)
          }}
        />
      )}
    </div>
  )
}

// ── Detail Panel ──────────────────────────────────────────────────────────────

function CampaignDetailPanel({
  campaign, onClose, onEdit, onWorkflow, onDelete,
}: {
  campaign: Campaign
  onClose: () => void
  onEdit: () => void
  onWorkflow: () => void
  onDelete: () => void
}) {
  const cfg = STATUS_CONFIG[campaign.status]
  return (
    <div className="w-80 shrink-0 surface p-5 flex flex-col gap-4 overflow-y-auto self-start sticky top-0">
      <div className="flex items-start justify-between gap-2">
        <h2 className="text-sm font-semibold leading-snug">{campaign.name}</h2>
        <button onClick={onClose} className="text-muted-foreground hover:text-foreground mt-0.5 shrink-0">
          <X size={14} />
        </button>
      </div>

      <span className={`self-start text-xs px-2 py-0.5 rounded-full font-medium ${cfg.cls}`}>
        {cfg.label}
      </span>

      {(campaign.start_date || campaign.end_date) && (
        <DetailRow label="Timeline">
          <span className="flex items-center gap-1.5">
            <CalendarRange size={12} className="text-muted-foreground" />
            {campaign.start_date
              ? new Date(campaign.start_date + 'T00:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
              : '?'}
            {' — '}
            {campaign.end_date
              ? new Date(campaign.end_date + 'T00:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
              : 'Ongoing'}
          </span>
        </DetailRow>
      )}

      {campaign.description && (
        <DetailRow label="Description">
          <span className="text-xs leading-relaxed whitespace-pre-wrap">{campaign.description}</span>
        </DetailRow>
      )}

      {campaign.objective && (
        <DetailRow label="Objective">
          <span className="text-xs leading-relaxed whitespace-pre-wrap">{campaign.objective}</span>
        </DetailRow>
      )}

      {campaign.purpose && (
        <DetailRow label="Purpose">
          <span className="text-xs leading-relaxed whitespace-pre-wrap">{campaign.purpose}</span>
        </DetailRow>
      )}

      {campaign.expected_outputs && (
        <DetailRow label="Expected Outputs">
          <span className="text-xs leading-relaxed whitespace-pre-wrap">{campaign.expected_outputs}</span>
        </DetailRow>
      )}

      {campaign.created_by && (
        <div className="text-xs text-muted-foreground">Created by {campaign.created_by}</div>
      )}

      <button
        onClick={onWorkflow}
        className="button-primary flex items-center justify-center gap-2 rounded-md px-3 py-2 text-xs font-medium"
      >
        <ListChecks size={13} /> Open workflow
      </button>

      <div className="flex gap-2 mt-auto pt-2 border-t border-border">
        <button
          onClick={onEdit}
          className="flex-1 button-secondary rounded-md px-3 py-1.5 text-xs font-medium transition-colors"
        >
          Edit
        </button>
        <button
          onClick={onDelete}
          className="flex-1 rounded-md px-3 py-1.5 text-xs font-medium border border-destructive text-destructive hover:bg-destructive hover:text-destructive-foreground transition-colors"
        >
          Delete
        </button>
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

// ── Modal ─────────────────────────────────────────────────────────────────────

function CampaignModal({
  campaign, onClose, onSaved,
}: {
  campaign: Campaign | null
  onClose: () => void
  onSaved: (created?: Campaign) => void
}) {
  const isEdit = campaign !== null
  const [form, setForm] = useState(
    campaign
      ? {
          name: campaign.name,
          description: campaign.description ?? '',
          start_date: campaign.start_date ?? '',
          end_date: campaign.end_date ?? '',
          objective: campaign.objective ?? '',
          purpose: campaign.purpose ?? '',
          expected_outputs: campaign.expected_outputs ?? '',
          status: campaign.status,
        }
      : { ...BLANK },
  )

  const set = (field: string, value: string) => setForm((f) => ({ ...f, [field]: value }))

  const saveMutation = useMutation({
    mutationFn: () => {
      const payload = {
        name: form.name.trim(),
        description: form.description.trim(),
        start_date: form.start_date,
        end_date: form.end_date,
        objective: form.objective.trim(),
        purpose: form.purpose.trim(),
        expected_outputs: form.expected_outputs.trim(),
        status: form.status,
        updated: new Date().toISOString(),
      }
      return isEdit
        ? updateRecord('marketing_campaigns', campaign!.id, payload)
        : createRecord<Campaign>('marketing_campaigns', { ...payload, created: new Date().toISOString() })
    },
    onSuccess: (record) => {
      toast.success(isEdit ? 'Campaign updated' : 'Campaign created')
      onSaved(isEdit ? undefined : (record as Campaign))
    },
    onError: () => toast.error('Failed to save campaign'),
  })

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!form.name.trim()) { toast.error('Name is required'); return }
    saveMutation.mutate()
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm">
      <div className="relative w-full max-w-lg bg-card border border-border rounded-xl shadow-xl mx-4 max-h-[90vh] flex flex-col">
        <div className="flex items-center justify-between px-6 py-4 border-b border-border shrink-0">
          <h2 className="text-base font-semibold">{isEdit ? 'Edit Campaign' : 'New Campaign'}</h2>
          <button onClick={onClose} className="text-muted-foreground hover:text-foreground transition-colors">
            <X size={16} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="overflow-y-auto px-6 py-5 space-y-4 flex-1">
          <div>
            <label className="block text-xs font-medium text-muted-foreground mb-1">Campaign name *</label>
            <input
              type="text"
              value={form.name}
              onChange={(e) => set('name', e.target.value)}
              placeholder="e.g. Spring 2026 Product Launch"
              className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-primary"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-muted-foreground mb-1">Start Date</label>
              <input type="date"
                onClick={(e) => { try { (e.target as HTMLInputElement).showPicker(); } catch(err) {} }} value={form.start_date} onChange={(e) => set('start_date', e.target.value)}
                className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-primary" />
            </div>
            <div>
              <label className="block text-xs font-medium text-muted-foreground mb-1">End Date</label>
              <input type="date"
                onClick={(e) => { try { (e.target as HTMLInputElement).showPicker(); } catch(err) {} }} value={form.end_date} onChange={(e) => set('end_date', e.target.value)}
                className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-primary" />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-muted-foreground mb-1">Status</label>
            <select value={form.status} onChange={(e) => set('status', e.target.value)}
              className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-primary">
              {(Object.keys(STATUS_CONFIG) as CampaignStatus[]).map((s) => (
                <option key={s} value={s}>{STATUS_CONFIG[s].label}</option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-muted-foreground mb-1">Description</label>
            <textarea value={form.description} onChange={(e) => set('description', e.target.value)}
              rows={2} placeholder="Brief overview of this campaign…"
              className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-primary resize-none" />
          </div>

          <div>
            <label className="block text-xs font-medium text-muted-foreground mb-1">Objective</label>
            <textarea value={form.objective} onChange={(e) => set('objective', e.target.value)}
              rows={2} placeholder="What are we trying to achieve with this campaign?"
              className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-primary resize-none" />
          </div>

          <div>
            <label className="block text-xs font-medium text-muted-foreground mb-1">Purpose</label>
            <textarea value={form.purpose} onChange={(e) => set('purpose', e.target.value)}
              rows={2} placeholder="Why are we running this campaign? What's the strategic reason?"
              className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-primary resize-none" />
          </div>

          <div>
            <label className="block text-xs font-medium text-muted-foreground mb-1">Expected Outputs / KPIs</label>
            <textarea value={form.expected_outputs} onChange={(e) => set('expected_outputs', e.target.value)}
              rows={3} placeholder="What deliverables, KPIs, or outcomes do we expect? e.g. 50 qualified leads, 3 content pieces per week, 10% open rate…"
              className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-primary resize-none" />
          </div>
        </form>

        <div className="flex items-center justify-end gap-2 px-6 py-4 border-t border-border shrink-0">
          <button type="button" onClick={onClose}
            className="px-4 py-2 text-sm font-medium rounded-md border border-border text-muted-foreground hover:bg-muted transition-colors">
            Cancel
          </button>
          <button onClick={handleSubmit} disabled={saveMutation.isPending}
            className="button-primary px-4 py-2 text-sm font-medium rounded-md transition-colors disabled:opacity-50">
            {saveMutation.isPending ? 'Saving…' : isEdit ? 'Save Changes' : 'Create Campaign'}
          </button>
        </div>
      </div>
    </div>
  )
}
