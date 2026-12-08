import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { BookOpen, Pencil, Plus, Trash2, X, Wand2 } from 'lucide-react'
import { isAxiosError } from 'axios'
import toast from 'react-hot-toast'
import {
  KNOWLEDGE_BUCKETS, KNOWLEDGE_CATEGORIES, bucketOf, createBrandKnowledge, deleteBrandKnowledge, getSkillStatus,
  listBrandKnowledge, publishSkill, updateBrandKnowledge,
  type BrandKnowledge, type BrandKnowledgeInput, type KnowledgeBucket, type KnowledgeCategory,
} from '../api/brandKnowledge'
import { confirmToast } from '../lib/confirmToast'

export default function KnowledgeBase() {
  const qc = useQueryClient()
  const [editing, setEditing] = useState<BrandKnowledge | 'new' | null>(null)
  const [bucket, setBucket] = useState<KnowledgeBucket>('campaigns')

  const { data: entries = [], isLoading, isError } = useQuery({ queryKey: ['brand-knowledge'], queryFn: listBrandKnowledge })
  const refresh = () => qc.invalidateQueries({ queryKey: ['brand-knowledge'] })

  const toggle = useMutation({
    mutationFn: (e: BrandKnowledge) => updateBrandKnowledge(e.id, { is_active: !e.is_active }),
    onSuccess: refresh,
    onError: () => toast.error('Could not update entry'),
  })
  const remove = useMutation({
    mutationFn: (id: string) => deleteBrandKnowledge(id),
    onSuccess: () => { refresh(); toast.success('Entry deleted') },
    onError: () => toast.error('Could not delete entry'),
  })

  const bucketEntries = entries.filter((e) => bucketOf(e) === bucket)
  const grouped = KNOWLEDGE_CATEGORIES
    .map((c) => ({ ...c, items: bucketEntries.filter((e) => e.category === c.value) }))
    .filter((g) => g.items.length > 0)
  const activeBucket = KNOWLEDGE_BUCKETS.find((b) => b.value === bucket)!

  return (
    <div className="max-w-6xl">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold">Knowledge base</h1>
          <p className="text-sm text-muted-foreground mt-0.5">
            What the AI knows about your company. Active entries from every bucket are read each time a campaign is planned or an email is drafted.
          </p>
        </div>
        <button onClick={() => setEditing('new')} className="button-primary flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium">
          <Plus size={15} /> Add entry
        </button>
      </div>


      <div className="flex items-center gap-1 border-b border-border mb-2" role="tablist">
        {KNOWLEDGE_BUCKETS.map((b) => {
          const items = entries.filter((e) => bucketOf(e) === b.value)
          const review = items.filter((e) => e.source === 'learned' && !e.is_active).length
          return (
            <button
              key={b.value}
              role="tab"
              aria-selected={bucket === b.value}
              onClick={() => setBucket(b.value)}
              className={`-mb-px border-b-2 px-4 py-2 text-sm font-medium transition-colors ${
                bucket === b.value ? 'border-primary text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground'
              }`}
            >
              {b.label} <span className="text-xs text-muted-foreground">{items.length}</span>
              {review > 0 && <span className="ml-1.5 text-[11px] px-1.5 py-0.5 rounded-full chip-secondary">{review} to review</span>}
            </button>
          )
        })}
      </div>
      <p className="text-xs text-muted-foreground mb-4">{activeBucket.description}</p>

      <SkillCard key={bucket} bucket={activeBucket} />

      {isLoading ? (
        <div className="py-20 text-center text-sm text-muted-foreground">Loading…</div>
      ) : isError ? (
        <div role="alert" className="surface py-16 text-center text-sm text-destructive">Unable to load the knowledge base.</div>
      ) : bucketEntries.length === 0 ? (
        <div className="surface py-20 text-center">
          <BookOpen size={32} className="mx-auto text-muted-foreground mb-3" />
          <p className="text-sm font-medium">No {activeBucket.label.toLowerCase()} knowledge yet</p>
        </div>
      ) : (
        <div className="space-y-6">
          {grouped.map((group) => (
            <section key={group.value}>
              <h2 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground mb-2">{group.label}</h2>
              <div className="space-y-2">
                {group.items.map((entry) => (
                  <div key={entry.id} className={`surface p-4 ${entry.is_active ? '' : 'opacity-60'}`}>
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <h3 className="text-sm font-semibold">{entry.title}</h3>
                          {entry.source === 'learned' && !entry.is_active && (
                            <span className="text-[11px] px-2 py-0.5 rounded-full chip-secondary">needs review</span>
                          )}
                          {entry.source && entry.source !== 'manual' && (
                            <span className="text-[11px] px-2 py-0.5 rounded-full bg-muted text-muted-foreground">{entry.source}</span>
                          )}
                        </div>
                        <p className="mt-1.5 text-sm text-muted-foreground whitespace-pre-wrap">{entry.content}</p>
                      </div>
                      <div className="flex items-center gap-3 shrink-0">
                        <label className="flex items-center gap-1.5 text-xs text-muted-foreground cursor-pointer">
                          <input type="checkbox" checked={entry.is_active} onChange={() => toggle.mutate(entry)} />
                          Active
                        </label>
                        <button onClick={() => setEditing(entry)} aria-label="Edit entry" className="text-muted-foreground hover:text-primary"><Pencil size={13} /></button>
                        <button
                          aria-label="Delete entry"
                          onClick={() => confirmToast({ message: `Delete "${entry.title}"?`, onConfirm: () => remove.mutate(entry.id) })}
                          className="text-muted-foreground hover:text-destructive"
                        ><Trash2 size={13} /></button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          ))}
        </div>
      )}

      {editing && (
        <EntryModal
          entry={editing === 'new' ? null : editing}
          bucket={bucket}
          nextOrder={entries.reduce((max, e) => Math.max(max, e.sort_order), 0) + 10}
          onClose={() => setEditing(null)}
          onSaved={() => { setEditing(null); refresh() }}
        />
      )}
    </div>
  )
}

function EntryModal({ entry, bucket, nextOrder, onClose, onSaved }: {
  entry: BrandKnowledge | null
  bucket: KnowledgeBucket
  nextOrder: number
  onClose: () => void
  onSaved: () => void
}) {
  const [form, setForm] = useState<BrandKnowledgeInput>(
    entry
      ? { title: entry.title, category: entry.category, content: entry.content, is_active: entry.is_active, bucket: bucketOf(entry) }
      : { title: '', category: 'business', content: '', is_active: true, bucket },
  )
  const save = useMutation({
    mutationFn: () => {
      const input = { ...form, title: form.title.trim(), content: form.content.trim() }
      return entry ? updateBrandKnowledge(entry.id, input) : createBrandKnowledge(input, nextOrder)
    },
    onSuccess: () => { toast.success(entry ? 'Entry updated' : 'Entry added'); onSaved() },
    onError: () => toast.error('Failed to save entry'),
  })
  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!form.title.trim() || !form.content.trim()) { toast.error('Title and content are required'); return }
    save.mutate()
  }
  const field = 'w-full rounded-md border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-primary'

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm">
      <form onSubmit={submit} className="w-full max-w-lg bg-card border border-border rounded-xl shadow-xl mx-4 max-h-[90vh] flex flex-col">
        <div className="flex items-center justify-between px-6 py-4 border-b border-border">
          <h2 className="text-base font-semibold">{entry ? 'Edit entry' : 'Add entry'}</h2>
          <button type="button" onClick={onClose} className="text-muted-foreground hover:text-foreground"><X size={16} /></button>
        </div>
        <div className="overflow-y-auto px-6 py-5 space-y-4">
          <div>
            <label className="block text-xs font-medium text-muted-foreground mb-1">Title *</label>
            <input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} className={field} />
          </div>
          <div>
            <label className="block text-xs font-medium text-muted-foreground mb-1">Bucket</label>
            <select value={form.bucket} onChange={(e) => setForm({ ...form, bucket: e.target.value as KnowledgeBucket })} className={field}>
              {KNOWLEDGE_BUCKETS.map((b) => <option key={b.value} value={b.value}>{b.label}</option>)}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-muted-foreground mb-1">Category</label>
            <select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value as KnowledgeCategory })} className={field}>
              {KNOWLEDGE_CATEGORIES.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-muted-foreground mb-1">Content *</label>
            <textarea value={form.content} onChange={(e) => setForm({ ...form, content: e.target.value })} rows={9} className={`${field} resize-y`} />
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={form.is_active} onChange={(e) => setForm({ ...form, is_active: e.target.checked })} />
            Active (used by campaign planning and email drafting)
          </label>
        </div>
        <div className="flex justify-end gap-2 px-6 py-4 border-t border-border">
          <button type="button" onClick={onClose} className="px-4 py-2 text-sm font-medium rounded-md border border-border text-muted-foreground hover:bg-muted">Cancel</button>
          <button type="submit" disabled={save.isPending} className="button-primary px-4 py-2 text-sm font-medium rounded-md disabled:opacity-50">
            {save.isPending ? 'Saving…' : 'Save'}
          </button>
        </div>
      </form>
    </div>
  )
}

function SkillCard({ bucket }: { bucket: (typeof KNOWLEDGE_BUCKETS)[number] }) {
  const qc = useQueryClient()
  const queryKey = ['knowledge-skill', bucket.value]
  const { data: status } = useQuery({ queryKey, queryFn: () => getSkillStatus(bucket.value) })
  const publish = useMutation({
    mutationFn: () => publishSkill(bucket.value),
    onSuccess: () => {
      // Every skill carries the whole knowledge base, so a publish can make the others stale too.
      qc.invalidateQueries({ queryKey: ['knowledge-skill'] })
      toast.success('Skill published to Claude')
    },
    onError: (error) => toast.error(
      (isAxiosError(error) && error.response?.data?.message) || 'Could not publish the skill',
    ),
  })
  if (!status) return null

  const state = !status.published ? 'Not published yet' : status.up_to_date ? 'Up to date' : 'Knowledge base changed since the last publish'
  return (
    <div className="surface p-4 mb-6 flex items-center justify-between gap-4">
      <div className="flex items-start gap-3 min-w-0">
        <Wand2 size={16} className="mt-0.5 text-muted-foreground shrink-0" />
        <div className="min-w-0">
          <div className="text-sm font-semibold">Claude skill: {status.name}</div>
          <p className="text-xs text-muted-foreground mt-0.5">
            {status.configured
              ? `${state}. Publishing packages this bucket as the primary knowledge, the other buckets as background, and the ${bucket.label.toLowerCase()} playbooks into a skill that ${bucket.skillUse} uses.`
              : status.message}
          </p>
        </div>
      </div>
      <button
        onClick={() => publish.mutate()}
        disabled={!status.configured || publish.isPending || (status.published && status.up_to_date)}
        className="button-secondary shrink-0 rounded-md px-3 py-2 text-xs font-medium disabled:opacity-50"
      >
        {publish.isPending ? 'Publishing…' : status.published ? 'Update skill' : 'Publish skill'}
      </button>
    </div>
  )
}
