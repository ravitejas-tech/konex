import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  ArrowLeft, Bot, CalendarClock, Check, Copy, ExternalLink, Lock, RotateCcw, Send, Sparkles, X,
} from 'lucide-react'
import toast from 'react-hot-toast'
import {
  generatePostContent, getSocialPost, reviewSocialPosts, updateSocialPost,
  type GeneratedPost, type PostAction, type SocialPost,
} from '../api/calendar'
import { AIProgress, POST_STAGES } from '../components/AIProgress'
import PostPreview from '../components/PostPreview'
import PostVisualStudio from '../components/PostVisualStudio'
import { fileUrl } from '../api/design'
import { apiMessage } from '../lib/apiMessage'
import { PLATFORM_STYLE, POST_STATUS, STAGES, postStage, tint, type PostStage } from '../lib/platforms'

const field = 'w-full rounded-md border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-primary'
const X_LIMIT = 280

const formatWhen = (iso?: string) =>
  iso ? new Date(iso.replace(' ', 'T')).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : ''

/** A local datetime-local value for an ISO time, or for 10:00 on a calendar date. */
function toLocalInput(iso?: string, fallbackDate?: string): string {
  const date = iso ? new Date(iso.replace(' ', 'T')) : fallbackDate ? new Date(`${fallbackDate}T10:00:00`) : null
  if (!date || Number.isNaN(date.getTime())) return ''
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`
}

export default function SocialPostPage() {
  const { postId = '' } = useParams()
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const qc = useQueryClient()

  const { data: post, isLoading, isError } = useQuery({
    queryKey: ['social-post', postId],
    queryFn: () => getSocialPost(postId),
    enabled: !!postId,
    // While Higgsfield renders, check back until the visual lands.
    refetchInterval: (query) => (query.state.data?.visual_status === 'generating' ? 4000 : false),
  })

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['social-post', postId] })
    qc.invalidateQueries({ queryKey: ['social-posts'] })
    qc.invalidateQueries({ queryKey: ['campaign-posts'] })
    qc.invalidateQueries({ queryKey: ['calendar'] })
  }
  const transition = useMutation({
    mutationFn: (payload: { action: PostAction; note?: string; scheduled_at?: string; published_url?: string }) =>
      reviewSocialPosts({ post_ids: [postId], ...payload }),
    onSuccess: refresh,
    onError: (error) => toast.error(apiMessage(error, 'Could not update the post')),
  })

  if (isLoading) return <div className="py-20 text-center text-sm text-muted-foreground">Loading…</div>
  if (isError || !post) return <div role="alert" className="surface py-16 text-center text-sm text-destructive">This post could not be loaded.</div>

  const stage = postStage(post.status)
  const requested = params.get('tab') as PostStage | null
  // Opening a post shows its content first; the workflow's stage lists link straight to their own tab.
  const tab: Exclude<PostStage, 'done'> = requested === 'approval' || requested === 'publish' ? requested : 'content'
  const platform = PLATFORM_STYLE[post.platform]
  const status = POST_STATUS[post.status]
  const entry = post.expand?.entry
  const campaign = post.expand?.campaign

  return (
    <div className="max-w-7xl">
      <button onClick={() => navigate(-1)} className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground mb-4">
        <ArrowLeft size={13} /> Back
      </button>

      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4 mb-6">
        <div className="flex items-start gap-4 min-w-0">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl" style={{ backgroundColor: tint(platform.color, 18) }}>
            <platform.Icon size={22} style={{ color: platform.color }} />
          </div>
          <div className="min-w-0">
            <div className="text-xs text-muted-foreground">
              {campaign && <Link to={`/campaigns/${campaign.id}/workflow`} className="hover:text-foreground">{campaign.name}</Link>}
              {campaign && entry && ' · '}
              {entry?.publish_date && new Date(`${entry.publish_date}T00:00:00`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'long' })}
            </div>
            <h1 className="text-2xl font-bold leading-tight">{entry?.title ?? 'Post'}</h1>
            <div className="mt-1 text-sm text-muted-foreground">{platform.label} {post.format}</div>
          </div>
        </div>
        <span className="flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold" style={{ backgroundColor: tint(status.color, 18), color: status.color }}>
          <status.Icon size={12} strokeWidth={2.5} /> {status.label}
        </span>
      </div>

      <StageTracker stage={stage} />

      <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
        <div className="lg:sticky lg:top-4 self-start space-y-3">
          <div className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Preview</div>
          <PostPreview
            platform={post.platform}
            format={post.format}
            copy={post.copy}
            visualBrief={post.visual_brief}
            hashtags={post.hashtags}
            visualUrl={post.visual ? fileUrl('social_posts', post.id, post.visual) : undefined}
            videoUrl={post.video ? fileUrl('social_posts', post.id, post.video) : undefined}
            generating={post.visual_status === 'generating'}
          />
          {entry?.ai_generated && (
            <p className="flex items-center gap-1.5 text-xs text-muted-foreground"><Bot size={13} /> Written by AI. A human approves it before it can be published.</p>
          )}
        </div>

        <div className="surface p-0 overflow-hidden self-start">
          <div className="flex border-b border-border">
            {STAGES.map((s) => (
              <button
                key={s.key}
                onClick={() => setParams({ tab: s.key }, { replace: true })}
                className={`flex-1 px-4 py-3 text-sm font-medium transition-colors ${tab === s.key ? 'text-foreground border-b-2 border-primary -mb-px' : 'text-muted-foreground hover:text-foreground'}`}
              >
                {s.label}
              </button>
            ))}
          </div>
          <div className="p-5">
            {tab === 'content' && <ContentTab key={post.id} post={post} onSaved={refresh} transition={transition} />}
            {tab === 'approval' && <ApprovalTab post={post} transition={transition} goTo={(t) => setParams({ tab: t }, { replace: true })} />}
            {tab === 'publish' && <PublishTab post={post} transition={transition} goTo={(t) => setParams({ tab: t }, { replace: true })} />}
          </div>
        </div>
      </div>
    </div>
  )
}

type Transition = ReturnType<typeof useMutation<void, Error, { action: PostAction; note?: string; scheduled_at?: string; published_url?: string }>>

function StageTracker({ stage }: { stage: PostStage }) {
  const order: PostStage[] = ['content', 'approval', 'publish', 'done']
  const current = order.indexOf(stage)
  const steps = [...STAGES.map((s) => s.label), 'Live']
  return (
    <ol className="flex items-center gap-2">
      {steps.map((label, i) => {
        const done = i < current
        const active = i === current
        return (
          <li key={label} className="flex flex-1 items-center gap-2">
            <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold ${
              done ? 'bg-primary text-primary-foreground' : active ? 'border-2 border-primary text-primary' : 'border border-border text-muted-foreground'}`}>
              {done ? <Check size={12} strokeWidth={3} /> : i + 1}
            </span>
            <span className={`text-sm ${active ? 'font-semibold' : 'text-muted-foreground'}`}>{label}</span>
            {i < steps.length - 1 && <span className={`h-px flex-1 ${done ? 'bg-primary' : 'bg-border'}`} />}
          </li>
        )
      })}
    </ol>
  )
}

function ContentTab({ post, onSaved, transition }: { post: SocialPost; onSaved: () => void; transition: Transition }) {
  const [draft, setDraft] = useState({ copy: post.copy, visual_brief: post.visual_brief ?? '', hashtags: post.hashtags ?? '' })
  const [instruction, setInstruction] = useState('')
  const [suggestion, setSuggestion] = useState<GeneratedPost | null>(null)
  const dirty = draft.copy !== post.copy || draft.visual_brief !== (post.visual_brief ?? '') || draft.hashtags !== (post.hashtags ?? '')
  const locked = post.status === 'scheduled' || post.status === 'published'
  const needsReapproval = post.status === 'approved'

  const save = useMutation({
    mutationFn: () => updateSocialPost(post.id, draft),
    onSuccess: () => { toast.success(needsReapproval ? 'Saved. It needs approving again.' : 'Saved'); onSaved() },
    onError: (error) => toast.error(apiMessage(error, 'Could not save the post')),
  })
  const generate = useMutation({
    mutationFn: () => generatePostContent(post.id, instruction.trim()),
    onSuccess: (result) => setSuggestion(result),
    onError: (error) => toast.error(apiMessage(error, 'Could not write the post')),
  })

  useEffect(() => {
    if (!dirty) return
    const warn = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])

  if (locked) {
    return <Notice icon={Lock} color={POST_STATUS[post.status].color}>This post is {post.status}; its content can no longer change. Unschedule it on the Publish tab to edit it.</Notice>
  }
  const over = post.platform === 'x' && draft.copy.length > X_LIMIT

  return (
    <div className="space-y-5">
      {post.status === 'rejected' && post.review_note && (
        <Notice icon={X} color={POST_STATUS.rejected.color}><strong>Changes requested:</strong> {post.review_note}</Notice>
      )}

      <div className="rounded-lg border border-border p-4 space-y-3" style={{ backgroundColor: tint('#8B5CF6', 6) }}>
        <div className="flex items-center gap-2 text-sm font-semibold"><Sparkles size={15} className="text-primary" /> Write with AI</div>
        <div className="flex gap-2">
          <input
            value={instruction}
            onChange={(e) => setInstruction(e.target.value)}
            placeholder={post.status === 'rejected' ? 'Leave empty to address the feedback, or add instructions' : 'e.g. shorter, lead with the kiosk, warmer tone'}
            className={`${field} flex-1`}
          />
          <button onClick={() => generate.mutate()} disabled={generate.isPending} className="button-primary shrink-0 rounded-md px-3 py-2 text-sm font-medium disabled:opacity-50">
            {generate.isPending ? 'Writing…' : 'Generate'}
          </button>
        </div>
        <AIProgress active={generate.isPending} stages={POST_STAGES} />
        {suggestion && (
          <div className="rounded-md border border-border bg-card p-3 space-y-2">
            {suggestion.summary && <p className="text-xs text-muted-foreground">{suggestion.summary}</p>}
            <p className="text-sm whitespace-pre-wrap">{suggestion.copy}</p>
            {suggestion.hashtags && <p className="text-xs text-muted-foreground">{suggestion.hashtags}</p>}
            <div className="flex justify-end gap-2">
              <button onClick={() => setSuggestion(null)} className="text-xs text-muted-foreground hover:text-foreground">Discard</button>
              <button
                onClick={() => {
                  setDraft({ copy: suggestion.copy, visual_brief: suggestion.visual_brief || draft.visual_brief, hashtags: suggestion.hashtags })
                  setSuggestion(null)
                }}
                className="button-secondary rounded px-2.5 py-1 text-xs font-medium"
              >
                Use this
              </button>
            </div>
          </div>
        )}
      </div>

      <PostVisualStudio post={post} onChanged={onSaved} />

      <div className="space-y-3">
        <div>
          <label className="block text-xs font-medium text-muted-foreground mb-1">Post copy</label>
          <textarea value={draft.copy} onChange={(e) => setDraft({ ...draft, copy: e.target.value })} rows={post.platform === 'linkedin' ? 11 : 7} className={`${field} resize-y`} />
          {post.platform === 'x' && <div className={`text-right text-[11px] ${over ? 'text-destructive' : 'text-muted-foreground'}`}>{draft.copy.length}/{X_LIMIT}</div>}
        </div>
        <div>
          <label className="block text-xs font-medium text-muted-foreground mb-1">Visual brief</label>
          <textarea value={draft.visual_brief} onChange={(e) => setDraft({ ...draft, visual_brief: e.target.value })} rows={2} className={`${field} resize-y`} />
        </div>
        <div>
          <label className="block text-xs font-medium text-muted-foreground mb-1">Hashtags</label>
          <input value={draft.hashtags} onChange={(e) => setDraft({ ...draft, hashtags: e.target.value })} className={field} />
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-border">
        <span className="text-xs text-muted-foreground">
          {dirty ? (needsReapproval ? 'Unsaved. Saving sends it back for approval.' : 'Unsaved changes') : 'All changes saved'}
        </span>
        <div className="flex gap-2">
          <button onClick={() => save.mutate()} disabled={!dirty || !draft.copy.trim() || save.isPending} className="button-secondary rounded-md px-3 py-2 text-sm font-medium disabled:opacity-50">
            {save.isPending ? 'Saving…' : 'Save'}
          </button>
          {(post.status === 'draft' || post.status === 'rejected') && (
            <button
              onClick={() => transition.mutate({ action: 'submit' }, { onSuccess: () => toast.success('Sent for approval') })}
              disabled={dirty || !post.copy.trim() || transition.isPending}
              title={dirty ? 'Save your changes first' : undefined}
              className="button-primary flex items-center gap-1.5 rounded-md px-3 py-2 text-sm font-medium disabled:opacity-50"
            >
              <Send size={13} /> Submit for approval
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

function ApprovalTab({ post, transition, goTo }: { post: SocialPost; transition: Transition; goTo: (tab: PostStage) => void }) {
  const [rejecting, setRejecting] = useState(false)
  const [note, setNote] = useState('')
  const act = (action: PostAction, message: string, extra: { note?: string } = {}) =>
    transition.mutate({ action, ...extra }, { onSuccess: () => toast.success(message) })

  if (post.status === 'draft') {
    return <Notice icon={Lock} color={POST_STATUS.draft.color}>This post has no content yet. Write it on the Content tab and submit it for approval.</Notice>
  }

  return (
    <div className="space-y-5">
      {post.status === 'in_review' && <Notice icon={POST_STATUS.in_review.Icon} color={POST_STATUS.in_review.color}>Read the preview. Approve it as it is, or send it back with what needs to change.</Notice>}
      {post.status === 'rejected' && <Notice icon={X} color={POST_STATUS.rejected.color}><strong>Changes requested:</strong> {post.review_note}</Notice>}
      {['approved', 'scheduled', 'published'].includes(post.status) && post.approved_by && (
        <Notice icon={Check} color={POST_STATUS.approved.color}>Approved by <strong>{post.approved_by}</strong>{post.approved_at && ` on ${formatWhen(post.approved_at)}`}.</Notice>
      )}

      {rejecting ? (
        <div className="space-y-2">
          <label className="block text-xs font-medium text-muted-foreground">What needs to change?</label>
          <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={3} className={`${field} resize-y`} autoFocus />
          <div className="flex justify-end gap-2">
            <button onClick={() => { setRejecting(false); setNote('') }} className="text-sm text-muted-foreground hover:text-foreground">Cancel</button>
            <button
              onClick={() => { act('reject', 'Sent back for changes', { note: note.trim() }); setRejecting(false); setNote('') }}
              disabled={!note.trim() || transition.isPending}
              className="rounded-md px-3 py-2 text-sm font-medium text-white disabled:opacity-50"
              style={{ backgroundColor: POST_STATUS.rejected.color }}
            >
              Send back
            </button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          {['in_review', 'rejected'].includes(post.status) && (
            <button onClick={() => act('approve', 'Approved')} disabled={transition.isPending} className="flex items-center gap-1.5 rounded-md px-4 py-2 text-sm font-semibold text-white disabled:opacity-50" style={{ backgroundColor: POST_STATUS.approved.color }}>
              <Check size={15} strokeWidth={3} /> Approve
            </button>
          )}
          {['in_review', 'approved'].includes(post.status) && (
            <button onClick={() => setRejecting(true)} className="rounded-md border border-border px-4 py-2 text-sm font-medium text-muted-foreground hover:bg-muted">Request changes</button>
          )}
          {['approved', 'rejected'].includes(post.status) && (
            <button onClick={() => act('reopen', 'Back in review')} disabled={transition.isPending} className="flex items-center gap-1.5 rounded-md px-3 py-2 text-sm text-muted-foreground hover:text-foreground disabled:opacity-50">
              <RotateCcw size={13} /> Reopen review
            </button>
          )}
          {post.status === 'approved' && (
            <button onClick={() => goTo('publish')} className="button-primary ml-auto rounded-md px-4 py-2 text-sm font-medium">Go to publish →</button>
          )}
        </div>
      )}
    </div>
  )
}

function PublishTab({ post, transition, goTo }: { post: SocialPost; transition: Transition; goTo: (tab: PostStage) => void }) {
  const [when, setWhen] = useState(toLocalInput(post.scheduled_at, post.expand?.entry?.publish_date))
  const [liveUrl, setLiveUrl] = useState('')
  const act = (payload: { action: PostAction; scheduled_at?: string; published_url?: string }, message: string) =>
    transition.mutate(payload, { onSuccess: () => toast.success(message) })
  const fullText = [post.copy, post.hashtags].filter(Boolean).join('\n\n')

  if (!['approved', 'scheduled', 'published'].includes(post.status)) {
    return (
      <div className="space-y-3">
        <Notice icon={Lock} color={POST_STATUS[post.status].color}>A post can only be published once a human has approved it.</Notice>
        <button onClick={() => goTo(postStage(post.status) === 'content' ? 'content' : 'approval')} className="button-secondary rounded-md px-3 py-2 text-sm font-medium">
          Go to {postStage(post.status) === 'content' ? 'content' : 'approval'} →
        </button>
      </div>
    )
  }

  if (post.status === 'published') {
    return (
      <div className="space-y-3">
        <Notice icon={POST_STATUS.published.Icon} color={POST_STATUS.published.color}>
          Published {post.published_at && `on ${formatWhen(post.published_at)}`}{post.published_by && <> by <strong>{post.published_by}</strong></>}.
        </Notice>
        {post.published_url && (
          <a href={post.published_url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 text-sm text-primary hover:underline">
            View the live post <ExternalLink size={13} />
          </a>
        )}
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <p className="text-xs text-muted-foreground">
        Direct posting to {PLATFORM_STYLE[post.platform].label} needs the account connected, which is not set up yet. For now, schedule it, post it yourself on the day, then mark it published.
      </p>

      <section className="space-y-2">
        <div className="flex items-center gap-2 text-sm font-semibold"><CalendarClock size={15} /> {post.status === 'scheduled' ? 'Scheduled' : 'Schedule'}</div>
        {post.status === 'scheduled' && <p className="text-sm">Goes out <strong>{formatWhen(post.scheduled_at)}</strong>.</p>}
        <div className="flex flex-wrap gap-2">
          <input type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} className={`${field} w-auto`} />
          <button
            onClick={() => act({ action: 'schedule', scheduled_at: new Date(when).toISOString() }, 'Scheduled')}
            disabled={!when || transition.isPending}
            className="button-primary rounded-md px-3 py-2 text-sm font-medium disabled:opacity-50"
          >
            {post.status === 'scheduled' ? 'Reschedule' : 'Schedule'}
          </button>
          {post.status === 'scheduled' && (
            <button onClick={() => act({ action: 'unschedule' }, 'Unscheduled')} disabled={transition.isPending} className="rounded-md px-3 py-2 text-sm text-muted-foreground hover:text-foreground">Unschedule</button>
          )}
        </div>
        {when && new Date(when).getTime() < Date.now() && (
          <p className="text-xs" style={{ color: POST_STATUS.in_review.color }}>That time has already passed.</p>
        )}
      </section>

      <section className="space-y-2">
        <div className="text-sm font-semibold">Post it</div>
        <button
          onClick={() => navigator.clipboard.writeText(fullText).then(() => toast.success('Copied'), () => toast.error('Could not copy'))}
          className="button-secondary flex items-center gap-1.5 rounded-md px-3 py-2 text-sm font-medium"
        >
          <Copy size={13} /> Copy text and hashtags
        </button>
      </section>

      <section className="space-y-2 pt-4 border-t border-border">
        <div className="text-sm font-semibold">Mark as published</div>
        <div className="flex flex-wrap gap-2">
          <input value={liveUrl} onChange={(e) => setLiveUrl(e.target.value)} placeholder="Link to the live post (optional)" className={`${field} flex-1 min-w-[14rem]`} />
          <button
            onClick={() => act({ action: 'publish', published_url: liveUrl.trim() || undefined }, 'Marked as published')}
            disabled={transition.isPending}
            className="rounded-md px-3 py-2 text-sm font-semibold text-white disabled:opacity-50"
            style={{ backgroundColor: POST_STATUS.published.color }}
          >
            Mark published
          </button>
        </div>
      </section>
    </div>
  )
}

function Notice({ icon: Icon, color, children }: { icon: typeof Check; color: string; children: React.ReactNode }) {
  return (
    <div className="flex gap-2.5 rounded-md p-3 text-sm" style={{ backgroundColor: tint(color, 10), border: `1px solid ${tint(color, 35)}` }}>
      <Icon size={15} className="mt-0.5 shrink-0" style={{ color }} />
      <div>{children}</div>
    </div>
  )
}
