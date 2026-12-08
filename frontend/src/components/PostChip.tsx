import { APPROVAL_STYLE, PLATFORM_STYLE, POST_STATUS, approvalState, tint } from '../lib/platforms'
import type { SocialPost } from '../api/calendar'

/**
 * One post on a calendar day. The colour is the platform; the outline and the corner mark are
 * the approval state: dashed until a human approves, solid afterwards. The corner mark is the post's status.
 */
export default function PostChip({ post, title, selected, onClick, draggable, onDragStart, onDragEnd }: {
  post: SocialPost
  title: string
  selected: boolean
  onClick: () => void
  draggable?: boolean
  onDragStart?: () => void
  onDragEnd?: () => void
}) {
  const platform = PLATFORM_STYLE[post.platform]
  const state = approvalState(post.status)
  const approval = APPROVAL_STYLE[state]
  const status = POST_STATUS[post.status]
  return (
    <button
      onClick={onClick}
      draggable={draggable}
      onDragStart={(e) => { e.dataTransfer.setData('text/plain', post.id); e.dataTransfer.effectAllowed = 'move'; onDragStart?.() }}
      onDragEnd={onDragEnd}
      title={`${platform.label} · ${post.format} · ${status.label}\n${title}`}
      className={`w-full flex items-center gap-1 rounded px-1.5 py-[3px] text-left text-[11px] leading-tight transition-colors hover:brightness-110 ${draggable ? 'cursor-grab active:cursor-grabbing' : ''} ${selected ? 'ring-1 ring-primary' : ''}`}
      style={{
        backgroundColor: tint(platform.color, state === 'approved' ? 24 : 9),
        borderLeft: `3px solid ${platform.color}`,
        outline: state === 'approved' ? 'none' : `1px ${state === 'changes' ? 'solid' : 'dashed'} ${tint(state === 'changes' ? approval.color : platform.color, 60)}`,
        outlineOffset: -1,
      }}
    >
      <platform.Icon size={11} style={{ color: platform.color }} className="shrink-0" />
      <span className="truncate flex-1 font-medium">{title}</span>
      <span
        className="shrink-0 flex h-3.5 w-3.5 items-center justify-center rounded-full text-white"
        style={{ backgroundColor: status.color }}
        aria-label={status.label}
      >
        <status.Icon size={9} strokeWidth={3} />
      </span>
    </button>
  )
}
