import { useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { Sparkles, X } from 'lucide-react'
import toast from 'react-hot-toast'
import type { LearningDraft } from '../api/campaignAI'
import { apiMessage } from '../lib/apiMessage'
import { AIProgress, LEARNINGS_STAGES } from './AIProgress'

interface Draft extends LearningDraft { keep: boolean }

interface LearningsModalProps {
  /** What the lessons are learned from, e.g. "campaign" or "email template". */
  subject: string
  placeholder: string
  draftLearnings: (outcome: string) => Promise<LearningDraft[]>
  saveLearnings: (entries: LearningDraft[]) => Promise<number>
  onClose: () => void
}

export default function LearningsModal({ subject, placeholder, draftLearnings, saveLearnings, onClose }: LearningsModalProps) {
  const [outcome, setOutcome] = useState('')
  const [drafts, setDrafts] = useState<Draft[] | null>(null)

  const draft = useMutation({
    mutationFn: () => draftLearnings(outcome.trim()),
    onSuccess: (entries) => setDrafts(entries.map((e) => ({ ...e, keep: true }))),
    onError: (error) => toast.error(apiMessage(error, 'Could not draft learnings')),
  })
  const save = useMutation({
    mutationFn: () => saveLearnings((drafts ?? []).filter((d) => d.keep).map(({ keep: _keep, ...entry }) => entry)),
    onSuccess: (saved) => {
      toast.success(`${saved} learning${saved === 1 ? '' : 's'} saved for admin review`)
      onClose()
    },
    onError: (error) => toast.error(apiMessage(error, 'Could not save learnings')),
  })

  const update = (index: number, patch: Partial<Draft>) =>
    setDrafts((current) => current!.map((d, i) => (i === index ? { ...d, ...patch } : d)))
  const field = 'w-full rounded-md border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-primary'
  const kept = drafts?.filter((d) => d.keep).length ?? 0

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm">
      <div className="w-full max-w-xl bg-card border border-border rounded-xl shadow-xl mx-4 max-h-[90vh] flex flex-col">
        <div className="flex items-center justify-between px-6 py-4 border-b border-border">
          <h2 className="text-base font-semibold">Capture learnings</h2>
          <button onClick={onClose} aria-label="Close" className="text-muted-foreground hover:text-foreground"><X size={16} /></button>
        </div>

        <div className="overflow-y-auto px-6 py-5 space-y-4">
          {drafts === null ? (
            <>
              <p className="text-sm text-muted-foreground">
                Tell Claude how this {subject} performed: results, replies, leads, what worked, what did not. It drafts lessons for the knowledge base; you review them before anything is saved.
              </p>
              <textarea
                value={outcome}
                onChange={(e) => setOutcome(e.target.value)}
                rows={8}
                placeholder={placeholder}
                className={`${field} resize-y`}
              />
              <AIProgress active={draft.isPending} stages={LEARNINGS_STAGES} />
            </>
          ) : drafts.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nothing durable to remember from that account. Add more detail and try again.</p>
          ) : (
            <>
              <p className="text-sm text-muted-foreground">
                Edit or untick drafts. Saved entries stay inactive until an admin turns them on in the Knowledge Base.
              </p>
              {drafts.map((d, i) => (
                <div key={i} className={`rounded-md border border-border p-3 space-y-2 ${d.keep ? '' : 'opacity-50'}`}>
                  <label className="flex items-center gap-2 text-xs text-muted-foreground">
                    <input type="checkbox" checked={d.keep} onChange={(e) => update(i, { keep: e.target.checked })} />
                    Save this ({d.category})
                  </label>
                  <input value={d.title} onChange={(e) => update(i, { title: e.target.value })} className={field} />
                  <textarea value={d.content} onChange={(e) => update(i, { content: e.target.value })} rows={3} className={`${field} resize-y`} />
                </div>
              ))}
            </>
          )}
        </div>

        <div className="flex justify-end gap-2 px-6 py-4 border-t border-border">
          {drafts !== null && (
            <button onClick={() => setDrafts(null)} className="px-4 py-2 text-sm font-medium rounded-md border border-border text-muted-foreground hover:bg-muted">
              Back
            </button>
          )}
          {drafts === null || drafts.length === 0 ? (
            <button
              onClick={() => draft.mutate()}
              disabled={draft.isPending || outcome.trim().length < 20}
              className="button-primary flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-md disabled:opacity-50"
            >
              <Sparkles size={14} /> {draft.isPending ? 'Drafting…' : 'Draft learnings'}
            </button>
          ) : (
            <button
              onClick={() => save.mutate()}
              disabled={save.isPending || kept === 0}
              className="button-primary px-4 py-2 text-sm font-medium rounded-md disabled:opacity-50"
            >
              {save.isPending ? 'Saving…' : `Save ${kept} for review`}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
