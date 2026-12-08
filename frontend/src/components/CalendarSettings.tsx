import { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Plus, Pencil, Trash2, Check, X, GripVertical } from 'lucide-react'
import toast from 'react-hot-toast'
import { createCalendarConfig, deleteCalendarConfig, listCalendarConfig, updateCalendarConfig, type PocketBaseCalendarConfig } from '../api/calendar'
import { confirmToast } from '../lib/confirmToast'

type ConfigType = 'formats' | 'pillars' | 'platforms' | 'tags'

const CONFIG_TABS: { key: ConfigType; label: string; description: string }[] = [
  { key: 'formats',   label: 'Content Formats',  description: 'Types of content (carousel, video, blog…)' },
  { key: 'pillars',   label: 'Content Pillars',  description: 'Strategic themes that guide your content' },
  { key: 'platforms', label: 'Platforms',         description: 'Distribution channels (Instagram, LinkedIn…)' },
  { key: 'tags',      label: 'Tags',              description: 'Labels for categorising and filtering entries' },
]

// ── Inline editable row ───────────────────────────────────────────────────────

function ConfigRow({
  item,
  configType,
  onDeleted,
  onUpdated,
}: {
  item: PocketBaseCalendarConfig
  configType: ConfigType
  onDeleted: () => void
  onUpdated: () => void
}) {
  const qc = useQueryClient()
  const [editing, setEditing] = useState(false)
  const [name, setName] = useState(item.name)

  const updateMut = useMutation({
    mutationFn: (data: Partial<PocketBaseCalendarConfig>) =>
      updateCalendarConfig(configType, item.id, data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['cal-config', configType] })
      onUpdated()
      setEditing(false)
      toast.success('Updated')
    },
    onError: () => toast.error('Failed to update'),
  })

  const deleteMut = useMutation({
    mutationFn: () => deleteCalendarConfig(configType, item.id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['cal-config', configType] })
      onDeleted()
      toast.success('Deleted')
    },
    onError: () => toast.error('Failed to delete'),
  })

  const toggleActive = () => updateMut.mutate({ is_active: !item.is_active })

  const saveEdit = () => {
    const trimmed = name.trim()
    if (!trimmed) { toast.error('Name cannot be empty'); return }
    updateMut.mutate({ name: trimmed })
  }

  return (
    <div className={`flex items-center gap-3 px-4 py-2.5 border-b last:border-0 border-border group ${!item.is_active ? 'opacity-50' : ''}`}>
      <GripVertical size={13} className="text-muted-foreground shrink-0 cursor-grab" />

      {editing ? (
        <input
          autoFocus
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') saveEdit(); if (e.key === 'Escape') { setName(item.name); setEditing(false) } }}
          className="flex-1 rounded border border-primary bg-background px-2 py-1 text-sm focus:outline-none"
        />
      ) : (
        <span className="flex-1 text-sm">{item.name}</span>
      )}

      <span className="text-[10px] font-mono text-muted-foreground hidden sm:inline">{item.slug}</span>

      <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity shrink-0">
        {editing ? (
          <>
            <button onClick={saveEdit} className="p-1 rounded text-emerald-600 hover:bg-emerald-50 transition-colors" title="Save">
              <Check size={13} />
            </button>
            <button onClick={() => { setName(item.name); setEditing(false) }} className="p-1 rounded text-muted-foreground hover:bg-muted transition-colors" title="Cancel">
              <X size={13} />
            </button>
          </>
        ) : (
          <>
            <button
              onClick={toggleActive}
              title={item.is_active ? 'Deactivate' : 'Activate'}
              className={`px-2 py-0.5 rounded text-[10px] font-medium border transition-colors ${item.is_active ? 'border-border text-muted-foreground hover:border-destructive hover:text-destructive' : 'border-emerald-300 text-emerald-600 hover:bg-emerald-50'}`}
            >
              {item.is_active ? 'Active' : 'Inactive'}
            </button>
            <button onClick={() => setEditing(true)} className="p-1 rounded text-muted-foreground hover:text-primary transition-colors" title="Rename">
              <Pencil size={13} />
            </button>
            <button
              onClick={() => confirmToast({ message: `Delete "${item.name}"?`, onConfirm: () => deleteMut.mutate() })}
              className="p-1 rounded text-muted-foreground hover:text-destructive transition-colors"
              title="Delete"
            >
              <Trash2 size={13} />
            </button>
          </>
        )}
      </div>
    </div>
  )
}

// ── Add item form ─────────────────────────────────────────────────────────────

function AddItemForm({ configType, onAdded }: { configType: ConfigType; onAdded: () => void }) {
  const qc = useQueryClient()
  const [name, setName] = useState('')

  const slugify = (s: string) =>
    s.toLowerCase().trim().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '')

  const createMut = useMutation({
    mutationFn: (body: { name: string; slug: string }) =>
      createCalendarConfig(configType, body.name, body.slug, 0),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['cal-config', configType] })
      onAdded()
      setName('')
      toast.success('Added')
    },
    onError: (err: unknown) =>
      toast.error(err instanceof Error ? err.message : 'Failed to add'),
  })

  const handle = () => {
    const trimmed = name.trim()
    if (!trimmed) { toast.error('Name is required'); return }
    createMut.mutate({ name: trimmed, slug: slugify(trimmed) })
  }

  return (
    <div className="flex items-center gap-2 px-4 py-3 border-t border-border bg-muted/30">
      <input
        value={name}
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter') handle() }}
        placeholder="New item name…"
        className="flex-1 rounded-md border border-border bg-background px-3 py-1.5 text-sm focus:outline-none focus:ring-1 focus:ring-primary"
      />
      <button
        onClick={handle}
        disabled={createMut.isPending}
        className="button-primary flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors disabled:opacity-50 shrink-0"
      >
        <Plus size={13} />
        Add
      </button>
    </div>
  )
}

// ── Main CalendarSettings ─────────────────────────────────────────────────────

export default function CalendarSettings() {
  const [activeTab, setActiveTab] = useState<ConfigType>('formats')

  const { data: items = [], isLoading } = useQuery<PocketBaseCalendarConfig[]>({
    queryKey: ['cal-config', activeTab],
    queryFn: () => listCalendarConfig(activeTab),
  })

  const qc = useQueryClient()
  const refresh = () => qc.invalidateQueries({ queryKey: ['cal-config', activeTab] })

  const activeTabInfo = CONFIG_TABS.find((t) => t.key === activeTab)!

  return (
    <div className="max-w-2xl">
      <div className="mb-5">
        <h2 className="text-base font-semibold">Calendar Settings</h2>
        <p className="text-sm text-muted-foreground mt-0.5">
          Configure the options available when creating calendar entries.
        </p>
      </div>

      {/* Tab bar */}
      <div className="flex gap-1 mb-4 border-b border-border">
        {CONFIG_TABS.map((tab) => (
          <button
            key={tab.key}
            onClick={() => setActiveTab(tab.key)}
            className={`px-4 py-2 text-sm font-medium border-b-2 -mb-px transition-colors ${
              activeTab === tab.key
                ? 'border-primary text-primary'
                : 'border-transparent text-muted-foreground hover:text-foreground'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Description */}
      <p className="text-xs text-muted-foreground mb-3">{activeTabInfo.description}</p>

      {/* List */}
      <div className="surface overflow-hidden">
        {isLoading ? (
          <div className="py-10 text-center text-sm text-muted-foreground">Loading…</div>
        ) : items.length === 0 ? (
          <div className="py-8 text-center text-sm text-muted-foreground">No items yet.</div>
        ) : (
          items.map((item) => (
            <ConfigRow
              key={item.id}
              item={item}
              configType={activeTab}
              onDeleted={refresh}
              onUpdated={refresh}
            />
          ))
        )}
        <AddItemForm configType={activeTab} onAdded={refresh} />
      </div>
    </div>
  )
}
