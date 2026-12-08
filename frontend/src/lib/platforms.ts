import { CalendarClock, Check, Clock, PenLine, Radio, X, Facebook, Instagram, Linkedin, Twitter, type LucideIcon } from 'lucide-react'

/** Brand colours per social platform, keyed by the calendar_platforms slug. */
export const PLATFORM_STYLE: Record<string, { label: string; color: string; Icon: LucideIcon }> = {
  linkedin:  { label: 'LinkedIn',  color: '#0A66C2', Icon: Linkedin },
  instagram: { label: 'Instagram', color: '#E1306C', Icon: Instagram },
  facebook:  { label: 'Facebook',  color: '#1B9AF7', Icon: Facebook },
  x:         { label: 'X',         color: '#8A8F98', Icon: Twitter },
}

export type ApprovalState = 'pending' | 'approved' | 'changes'

export const APPROVAL_STYLE: Record<ApprovalState, { label: string; color: string; Icon: LucideIcon }> = {
  pending:  { label: 'Awaiting approval',  color: '#F59E0B', Icon: Clock },
  approved: { label: 'Approved',           color: '#22C55E', Icon: Check },
  changes:  { label: 'Changes requested',  color: '#EF4444', Icon: X },
}

export type PostStatus = 'draft' | 'in_review' | 'approved' | 'rejected' | 'scheduled' | 'published'

export function approvalState(status: PostStatus): ApprovalState {
  if (status === 'approved' || status === 'scheduled' || status === 'published') return 'approved'
  return status === 'rejected' ? 'changes' : 'pending'
}

/** One state for a whole entry: any requested change wins, then anything still waiting. */
export function summarizeApproval(statuses: PostStatus[]): { state: ApprovalState; approved: number; total: number } | null {
  if (statuses.length === 0) return null
  const states = statuses.map(approvalState)
  const approved = states.filter((s) => s === 'approved').length
  const state: ApprovalState = states.includes('changes') ? 'changes' : approved === states.length ? 'approved' : 'pending'
  return { state, approved, total: states.length }
}

/** A translucent tint of a colour that works on both light and dark themes. */
export const tint = (color: string, percent: number) => `color-mix(in srgb, ${color} ${percent}%, transparent)`

/** Every post status, as the person working the post would describe it. */
export const POST_STATUS: Record<PostStatus, { label: string; color: string; Icon: LucideIcon }> = {
  draft:     { label: 'Needs content',     color: '#A8A29E', Icon: PenLine },
  rejected:  { label: 'Changes requested', color: '#EF4444', Icon: X },
  in_review: { label: 'Awaiting approval', color: '#F59E0B', Icon: Clock },
  approved:  { label: 'Ready to publish',  color: '#22C55E', Icon: Check },
  scheduled: { label: 'Scheduled',         color: '#8B5CF6', Icon: CalendarClock },
  published: { label: 'Published',         color: '#0EA5E9', Icon: Radio },
}

/** The workflow stage a post is in: content work, a human approval, or getting it live. */
export type PostStage = 'content' | 'approval' | 'publish' | 'done'

export function postStage(status: PostStatus): PostStage {
  if (status === 'draft' || status === 'rejected') return 'content'
  if (status === 'in_review') return 'approval'
  return status === 'published' ? 'done' : 'publish'
}

export const STAGES: { key: Exclude<PostStage, 'done'>; label: string }[] = [
  { key: 'content', label: 'Content' },
  { key: 'approval', label: 'Approval' },
  { key: 'publish', label: 'Publish' },
]
