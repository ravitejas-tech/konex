import { useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { ChevronRight, ImageOff } from 'lucide-react'
import { listCampaignPosts, type SocialPost } from '../api/calendar'
import { PLATFORM_STYLE, POST_STATUS, postStage, tint, type PostStatus } from '../lib/platforms'
import type { Campaign } from '../types'

type Stage = 'content' | 'approval' | 'publish'

const hasStatus = (...statuses: PostStatus[]) => (p: SocialPost) => statuses.includes(p.status)

/** A post is only complete once it has a visual too; a published post is past caring. */
const hasVisual = (p: SocialPost) => Boolean(p.visual || p.video)
const needsVisual = (p: SocialPost) => p.status !== 'published' && !hasVisual(p)
const needsCopy = hasStatus('draft')
const isComplete = (p: SocialPost) => !hasStatus('draft', 'rejected')(p) && hasVisual(p)

type Stat = { label: string; match: (p: SocialPost) => boolean; color: string }

// For each stage: the counts worth knowing, and which posts are this stage's work queue.
const STAGE_CONFIG: Record<Stage, { stats: Stat[]; inQueue: (p: SocialPost) => boolean; empty: string }> = {
  content: {
    stats: [
      { label: 'Needs copy', match: needsCopy, color: POST_STATUS.draft.color },
      { label: 'Needs visual', match: needsVisual, color: '#8B5CF6' },
      { label: 'Changes requested', match: hasStatus('rejected'), color: POST_STATUS.rejected.color },
      { label: 'Copy and visual done', match: isComplete, color: POST_STATUS.approved.color },
    ],
    inQueue: (p) => hasStatus('draft', 'rejected')(p) || needsVisual(p),
    empty: 'No post needs copy or a visual. Posts sent back from approval show up here.',
  },
  approval: {
    stats: [
      { label: 'Awaiting approval', match: hasStatus('in_review'), color: POST_STATUS.in_review.color },
      { label: 'Approved', match: hasStatus('approved', 'scheduled', 'published'), color: POST_STATUS.approved.color },
      { label: 'Changes requested', match: hasStatus('rejected'), color: POST_STATUS.rejected.color },
    ],
    inQueue: hasStatus('in_review'),
    empty: 'Nothing is waiting for approval.',
  },
  publish: {
    stats: [
      { label: 'Ready to publish', match: hasStatus('approved'), color: POST_STATUS.approved.color },
      { label: 'Scheduled', match: hasStatus('scheduled'), color: POST_STATUS.scheduled.color },
      { label: 'Published', match: hasStatus('published'), color: POST_STATUS.published.color },
    ],
    inQueue: hasStatus('approved', 'scheduled'),
    empty: 'No approved posts to publish yet.',
  },
}

const entryDate = (post: SocialPost) => post.expand?.entry?.publish_date ?? ''

export default function CampaignPostsStage({ campaign, stage, onGoToCalendar }: { campaign: Campaign; stage: Stage; onGoToCalendar: () => void }) {
  const navigate = useNavigate()
  const id = String(campaign.id)
  const { data: posts = [], isLoading, isError } = useQuery({ queryKey: ['campaign-posts', id], queryFn: () => listCampaignPosts(id) })
  const config = STAGE_CONFIG[stage]

  const queue = useMemo(
    () => posts.filter(config.inQueue).sort((a, b) => entryDate(a).localeCompare(entryDate(b))),
    [posts, config],
  )

  if (isLoading) return <div className="py-10 text-center text-sm text-muted-foreground">Loading posts…</div>
  if (isError) return <div role="alert" className="text-sm text-destructive">Could not load this campaign's posts.</div>
  if (posts.length === 0) {
    return (
      <div className="space-y-3">
        <p className="text-sm text-muted-foreground">This campaign has no posts yet. Create the calendar first.</p>
        <button onClick={onGoToCalendar} className="button-secondary px-3 py-2 text-sm font-medium rounded-md">Go to calendar plan</button>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <div className={`grid gap-3 ${config.stats.length === 4 ? 'sm:grid-cols-2 lg:grid-cols-4' : 'sm:grid-cols-3'}`}>
        {config.stats.map((stat) => {
          const count = posts.filter(stat.match).length
          const color = stat.color
          return (
            <div key={stat.label} className="rounded-lg p-4" style={{ backgroundColor: tint(color, 9), border: `1px solid ${tint(color, 30)}` }}>
              <div className="text-3xl font-bold tabular-nums" style={{ color }}>{count}</div>
              <div className="mt-1 text-sm text-muted-foreground">{stat.label}</div>
            </div>
          )
        })}
      </div>

      <div>
        <div className="mb-2 flex items-center justify-between">
          <div className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">To do · {queue.length}</div>
          <div className="text-xs text-muted-foreground">{posts.length} posts in this campaign</div>
        </div>
        {queue.length === 0 ? (
          <div className="rounded-lg border border-dashed border-border py-10 text-center text-sm text-muted-foreground">{config.empty}</div>
        ) : (
          <ul className="space-y-2">
            {queue.map((post) => {
              const platform = PLATFORM_STYLE[post.platform]
              const status = POST_STATUS[post.status]
              const date = entryDate(post)
              return (
                <li key={post.id}>
                  <button
                    onClick={() => navigate(`/posts/${post.id}?tab=${postStage(post.status) === 'done' ? 'publish' : stage}`)}
                    className="group flex w-full items-center gap-4 rounded-lg px-4 py-3 text-left transition-colors hover:bg-muted/50"
                    style={{ border: `1px solid ${tint(platform.color, 25)}`, borderLeft: `4px solid ${platform.color}` }}
                  >
                    <platform.Icon size={18} className="shrink-0" style={{ color: platform.color }} />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="truncate text-sm font-semibold">{post.expand?.entry?.title ?? 'Post'}</span>
                        <span className="shrink-0 text-xs text-muted-foreground">{platform.label} {post.format}</span>
                      </div>
                      <p className="truncate text-xs text-muted-foreground">
                        {post.status === 'rejected' && post.review_note ? `Changes requested: ${post.review_note}` : post.copy || 'No copy yet'}
                      </p>
                    </div>
                    <span className="hidden shrink-0 text-xs text-muted-foreground sm:block">
                      {date && new Date(`${date}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}
                    </span>
                    {stage === 'content' && needsVisual(post) && (
                      <span className="flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium" style={{ backgroundColor: tint('#8B5CF6', 18), color: '#8B5CF6' }}>
                        <ImageOff size={11} /> {post.visual_status === 'generating' ? 'Visual generating' : 'Needs visual'}
                      </span>
                    )}
                    <span className="flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium" style={{ backgroundColor: tint(status.color, 18), color: status.color }}>
                      <status.Icon size={11} strokeWidth={2.5} /> {status.label}
                    </span>
                    <ChevronRight size={16} className="shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
                  </button>
                </li>
              )
            })}
          </ul>
        )}
      </div>
    </div>
  )
}
