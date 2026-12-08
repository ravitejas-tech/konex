import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { isAxiosError } from 'axios'
import { CalendarDays, RefreshCw, Sparkles, Trash2 } from 'lucide-react'
import toast from 'react-hot-toast'
import {
  draftCampaignCalendar, resetCampaignCalendar, saveCampaignCalendar,
  type CalendarEntryDraft, type CalendarPostDraft,
} from '../api/campaignAI'
import { confirmToast } from '../lib/confirmToast'
import { AIProgress, CALENDAR_STAGES } from './AIProgress'
import type { Campaign } from '../types'

const PLATFORM_LABEL: Record<string, string> = { linkedin: 'LinkedIn', facebook: 'Facebook', instagram: 'Instagram', x: 'X' }
const X_LIMIT = 280
const field = 'w-full rounded-md border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-primary'

const apiMessage = (error: unknown, fallback: string) =>
  (isAxiosError(error) && error.response?.data?.message) || fallback

export default function CampaignCalendarStep({ campaign, onGoToChannels }: { campaign: Campaign; onGoToChannels: () => void }) {
  const qc = useQueryClient()
  const navigate = useNavigate()
  const id = String(campaign.id)
  const [entries, setEntries] = useState<CalendarEntryDraft[] | null>(null)
  const [feedback, setFeedback] = useState('')
  const refresh = () => qc.invalidateQueries({ queryKey: ['campaign', id] })

  const draft = useMutation({
    mutationFn: () => draftCampaignCalendar(id, feedback.trim()),
    onSuccess: (result) => { setEntries(result); setFeedback('') },
    onError: (error) => toast.error(apiMessage(error, 'Could not draft the calendar')),
  })
  const save = useMutation({
    mutationFn: () => saveCampaignCalendar(id, entries ?? []),
    onSuccess: (result) => {
      // Open the calendar on the campaign's first month rather than leaving the draft list on screen.
      const firstDate = (entries ?? []).map((entry) => entry.publish_date).sort()[0]
      setEntries(null)
      refresh()
      qc.invalidateQueries({ queryKey: ['calendar'] })
      qc.invalidateQueries({ queryKey: ['social-posts'] })
      toast.success(`Added ${result.entries} entries and ${result.posts} posts to the calendar`)
      navigate(`/calendar?campaign=${id}${firstDate ? `&month=${firstDate.slice(0, 7)}` : ''}`)
    },
    onError: (error) => toast.error(apiMessage(error, 'Could not create the calendar entries')),
  })
  const reset = useMutation({
    mutationFn: () => resetCampaignCalendar(id),
    onSuccess: () => { refresh(); toast.success('Calendar entries removed') },
    onError: (error) => toast.error(apiMessage(error, 'Could not start over')),
  })

  const created = campaign.workflow?.calendar
  if (!campaign.workflow?.channels?.length) {
    return (
      <div className="space-y-3">
        <p className="text-sm text-muted-foreground">Choose the audience and channels first; the calendar is built from them.</p>
        <button onClick={onGoToChannels} className="button-secondary px-3 py-2 text-sm font-medium rounded-md">Go to audience & channels</button>
      </div>
    )
  }

  if (created) {
    return (
      <div className="space-y-4">
        <div className="rounded-md border border-border p-4">
          <div className="flex items-center gap-2 text-sm font-semibold"><CalendarDays size={15} /> Calendar created</div>
          <p className="mt-1 text-sm text-muted-foreground">
            {created.entry_ids.length} entries with {created.post_count} platform posts were added to the marketing calendar, for review.
          </p>
          <div className="mt-3 flex items-center gap-3">
            <Link to={`/calendar?campaign=${id}`} className="button-primary px-3 py-2 text-sm font-medium rounded-md">Open the calendar</Link>
            <button
              onClick={() => confirmToast({
                message: `Delete these ${created.entry_ids.length} entries and their posts, and start over?`,
                confirmText: 'Start over',
                onConfirm: () => reset.mutate(),
              })}
              disabled={reset.isPending}
              className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-destructive disabled:opacity-50"
            >
              <Trash2 size={13} /> Start over
            </button>
          </div>
        </div>
      </div>
    )
  }

  if (entries === null) {
    return (
      <div className="space-y-3">
        <p className="text-sm text-muted-foreground">
          Claude turns the timeline and channels into calendar entries, each with a post written for every platform in your brand's voice. You review everything before it reaches the calendar.
        </p>
        <button
          onClick={() => draft.mutate()}
          disabled={draft.isPending}
          className="button-primary flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-md disabled:opacity-50"
        >
          <Sparkles size={14} /> {draft.isPending ? 'Writing the calendar…' : 'Generate calendar'}
        </button>
        <AIProgress active={draft.isPending} stages={CALENDAR_STAGES} slowAfterSeconds={120} />
        {draft.isPending && <p className="text-xs text-muted-foreground">This writes every post, so it can take a minute or two.</p>}
      </div>
    )
  }

  const updateEntry = (index: number, patch: Partial<CalendarEntryDraft>) =>
    setEntries((current) => current!.map((entry, i) => (i === index ? { ...entry, ...patch } : entry)))
  const updatePost = (entryIndex: number, postIndex: number, patch: Partial<CalendarPostDraft>) =>
    setEntries((current) => current!.map((entry, i) => (
      i === entryIndex ? { ...entry, posts: entry.posts.map((post, j) => (j === postIndex ? { ...post, ...patch } : post)) } : entry
    )))
  const removePost = (entryIndex: number, postIndex: number) =>
    setEntries((current) => current!
      .map((entry, i) => (i === entryIndex ? { ...entry, posts: entry.posts.filter((_, j) => j !== postIndex) } : entry))
      .filter((entry) => entry.posts.length > 0))
  const removeEntry = (index: number) => setEntries((current) => current!.filter((_, i) => i !== index))

  const postCount = entries.reduce((total, entry) => total + entry.posts.length, 0)
  const invalid = entries.length === 0 || entries.some((entry) => !entry.title.trim() || !entry.publish_date)

  return (
    <div className="space-y-5">
      <p className="text-sm text-muted-foreground">
        Review the draft. Edit anything, or remove what you do not want. Nothing is on the calendar until you add it.
      </p>

      {entries.map((entry, i) => (
        <div key={i} className="rounded-md border border-border p-4 space-y-4">
          <div className="flex items-start gap-3">
            <div className="flex-1 grid gap-3 sm:grid-cols-[1fr_160px]">
              <input value={entry.title} onChange={(e) => updateEntry(i, { title: e.target.value })} aria-label="Entry title" className={`${field} font-medium`} />
              <input
                type="date"
                value={entry.publish_date}
                min={campaign.start_date || undefined}
                max={campaign.end_date || undefined}
                onChange={(e) => updateEntry(i, { publish_date: e.target.value })}
                aria-label="Publish date"
                className={field}
              />
            </div>
            <button onClick={() => removeEntry(i)} aria-label="Remove entry" className="mt-2 text-muted-foreground hover:text-destructive"><Trash2 size={14} /></button>
          </div>
          <div className="flex flex-wrap gap-2 text-[11px] text-muted-foreground">
            {entry.phase && <span className="px-2 py-0.5 rounded-full bg-muted">{entry.phase}</span>}
            {entry.pillar && <span className="px-2 py-0.5 rounded-full bg-muted">{entry.pillar}</span>}
          </div>
          {entry.description && <p className="text-sm text-muted-foreground">{entry.description}</p>}

          <div className="space-y-3">
            {entry.posts.map((post, j) => {
              const over = post.platform === 'x' && post.copy.length > X_LIMIT
              return (
                <div key={post.platform} className="rounded-md bg-muted/40 p-3 space-y-2">
                  <div className="flex items-center justify-between">
                    <div className="text-sm font-semibold">{PLATFORM_LABEL[post.platform]} <span className="text-xs font-normal text-muted-foreground">· {post.format}</span></div>
                    <button onClick={() => removePost(i, j)} aria-label={`Remove ${PLATFORM_LABEL[post.platform]} post`} className="text-muted-foreground hover:text-destructive"><Trash2 size={13} /></button>
                  </div>
                  <textarea value={post.copy} onChange={(e) => updatePost(i, j, { copy: e.target.value })} rows={post.platform === 'linkedin' ? 7 : 4} className={`${field} resize-y`} />
                  {post.platform === 'x' && (
                    <div className={`text-right text-[11px] ${over ? 'text-destructive' : 'text-muted-foreground'}`}>{post.copy.length}/{X_LIMIT}{over && ' (a thread splits at blank lines)'}</div>
                  )}
                  <div className="grid gap-2 sm:grid-cols-2">
                    <div>
                      <label className="block text-[11px] text-muted-foreground mb-0.5">Visual</label>
                      <textarea value={post.visual_brief} onChange={(e) => updatePost(i, j, { visual_brief: e.target.value })} rows={2} className={`${field} resize-y`} />
                    </div>
                    <div>
                      <label className="block text-[11px] text-muted-foreground mb-0.5">Hashtags</label>
                      <input value={post.hashtags} onChange={(e) => updatePost(i, j, { hashtags: e.target.value })} className={field} />
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      ))}

      <div className="pt-2 border-t border-border space-y-3">
        <div className="flex gap-2">
          <input
            value={feedback}
            onChange={(e) => setFeedback(e.target.value)}
            placeholder="Want a different draft? e.g. fewer entries, more case studies"
            className={`${field} flex-1`}
          />
          <button
            onClick={() => confirmToast({
              message: 'Replace this draft with a new one? Your edits will be lost.',
              confirmText: 'Replace',
              variant: 'warning',
              onConfirm: () => draft.mutate(),
            })}
            disabled={draft.isPending}
            className="button-secondary flex items-center gap-2 px-3 py-2 text-sm font-medium rounded-md disabled:opacity-50"
          >
            <RefreshCw size={13} className={draft.isPending ? 'animate-spin' : ''} />
            {draft.isPending ? 'Writing…' : feedback.trim() ? 'Revise' : 'Regenerate'}
          </button>
        </div>
        <div className="flex items-center justify-between">
          <span className="text-xs text-muted-foreground">{entries.length} entries · {postCount} posts</span>
          <button
            onClick={() => save.mutate()}
            disabled={invalid || save.isPending}
            className="button-primary px-4 py-2 text-sm font-medium rounded-md disabled:opacity-50"
          >
            {save.isPending ? 'Adding…' : 'Add to calendar'}
          </button>
        </div>
      </div>
    </div>
  )
}
