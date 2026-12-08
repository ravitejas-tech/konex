import { Link } from 'react-router-dom'
import { ArrowRight, Bot, Trash2 } from 'lucide-react'
import type { SocialPost } from '../api/calendar'
import { fileUrl } from '../api/design'
import { APPROVAL_STYLE, PLATFORM_STYLE, POST_STATUS, summarizeApproval, tint } from '../lib/platforms'
import type { CalendarEntry } from '../types'

/** The entry's posts as cards; each opens its own post page for content, approval and publishing. */
export default function EntryPostsSection({ entry, posts, onOpen, onDeletePost }: {
  entry: CalendarEntry
  posts: SocialPost[]
  onOpen?: () => void
  onDeletePost?: (post: SocialPost) => void
}) {
  const summary = summarizeApproval(posts.map((p) => p.status))
  if (!summary) return null
  const style = APPROVAL_STYLE[summary.state]

  return (
    <div className="space-y-4">
      {entry.ai_generated && (
        <div className="flex items-center gap-2.5 rounded-lg p-3 text-sm" style={{ backgroundColor: tint(style.color, 10), border: `1px solid ${tint(style.color, 35)}` }}>
          <Bot size={16} className="shrink-0" style={{ color: style.color }} />
          <span className="flex-1">Written by AI. Every post needs a human approval before it can be published.</span>
          <strong className="shrink-0">{summary.approved}/{summary.total} approved</strong>
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-2">
        {posts.map((post) => {
          const platform = PLATFORM_STYLE[post.platform]
          const status = POST_STATUS[post.status]
          return (
            <div key={post.id} className="group/card relative flex">
            <Link
              to={`/posts/${post.id}`}
              onClick={onOpen}
              className="group flex w-full flex-col rounded-lg p-4 transition-all hover:-translate-y-0.5 hover:shadow-lg"
              style={{ backgroundColor: tint(platform.color, 8), border: `1px solid ${tint(platform.color, 30)}`, borderTop: `3px solid ${platform.color}` }}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 text-sm font-semibold">
                  <platform.Icon size={15} style={{ color: platform.color }} /> {platform.label}
                  <span className="text-xs font-normal text-muted-foreground">{post.format}</span>
                </span>
                <span className="flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium" style={{ backgroundColor: tint(status.color, 18), color: status.color }}>
                  <status.Icon size={11} strokeWidth={2.5} /> {status.label}
                </span>
              </div>
              {post.visual && (
                <img src={fileUrl('social_posts', post.id, post.visual, '480x0')} alt="" className="mt-3 aspect-video w-full rounded-md object-cover" loading="lazy" />
              )}
              <p className={`mt-3 flex-1 text-sm leading-relaxed whitespace-pre-wrap ${post.visual ? 'line-clamp-3' : 'line-clamp-6'}`}>{post.copy}</p>
              {post.status === 'rejected' && post.review_note && (
                <p className="mt-2 text-xs" style={{ color: status.color }}>Changes requested: {post.review_note}</p>
              )}
              <span className="mt-3 flex items-center gap-1 text-xs font-medium text-muted-foreground group-hover:text-foreground">
                Open post <ArrowRight size={12} className="transition-transform group-hover:translate-x-0.5" />
              </span>
            </Link>
            {onDeletePost && (
              <button
                onClick={() => onDeletePost(post)}
                aria-label={`Delete ${platform.label} post`}
                title={`Delete ${platform.label} post`}
                className="absolute bottom-3 right-3 rounded-md p-1.5 text-muted-foreground opacity-0 transition hover:bg-destructive/10 hover:text-destructive focus:opacity-100 group-hover/card:opacity-100"
              >
                <Trash2 size={14} />
              </button>
            )}
            </div>
          )
        })}
      </div>
    </div>
  )
}
