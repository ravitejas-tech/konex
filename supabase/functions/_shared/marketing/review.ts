import { list, struct, text } from './decode.ts'

export interface PostReviewRequest {
  entry_id: string
  post_ids: string[]
  action: string
  note: string
  scheduled_at: string
  published_url: string
}

export const decodePostReviewRequest = struct<PostReviewRequest>({
  entry_id: text,
  post_ids: list(text),
  action: text,
  note: text,
  scheduled_at: text,
  published_url: text,
})

// The post lifecycle: for each action, the statuses a post may move from.
// Content (draft, rejected) -> Approval (in_review) -> Publish (approved, scheduled) -> published.
export const POST_TRANSITIONS: Record<string, string[]> = {
  submit: ['draft', 'rejected'],
  approve: ['draft', 'in_review', 'rejected'],
  reject: ['in_review', 'approved'],
  reopen: ['approved', 'rejected'],
  schedule: ['approved', 'scheduled'],
  unschedule: ['scheduled'],
  publish: ['approved', 'scheduled'],
}

export const ACTION_VERBS: Record<string, string> = {
  submit: 'submitted for approval',
  approve: 'approved',
  reject: 'sent back',
  reopen: 'reopened',
  schedule: 'scheduled',
  unschedule: 'unscheduled',
  publish: 'marked as published',
}

export function allowedFrom(action: string): string[] | null {
  return Object.hasOwn(POST_TRANSITIONS, action) ? POST_TRANSITIONS[action] : null
}

export type PostChanges = Record<string, string | Date | null>

export function postActionChanges(
  action: string,
  username: string,
  note: string,
  scheduledAt: Date | null,
  publishedURL: string,
  now: Date,
): PostChanges {
  const clearApproval = { approved_by: '', approved_at: null }
  switch (action) {
    case 'submit':
    case 'reopen':
      return { status: 'in_review', ...clearApproval }
    case 'approve':
      return { status: 'approved', approved_by: username, approved_at: now, review_note: '' }
    case 'reject':
      return { status: 'rejected', review_note: note, scheduled_at: null, ...clearApproval }
    case 'schedule':
      return { status: 'scheduled', scheduled_at: scheduledAt }
    case 'unschedule':
      return { status: 'approved', scheduled_at: null }
    case 'publish':
      return { status: 'published', published_at: now, published_by: username, published_url: publishedURL }
    default:
      return {}
  }
}

// An entry follows its posts: published once every post is live, scheduled once every post is
// scheduled or live, and back in progress otherwise.
export function nextEntryStatus(current: string, postStatuses: string[]): string {
  if (postStatuses.length === 0) return current
  if (postStatuses.every((status) => status === 'published')) return 'published'
  if (postStatuses.every((status) => status === 'scheduled' || status === 'published')) return 'scheduled'
  return current === 'scheduled' || current === 'published' ? 'in_progress' : current
}

export function noChangeMessage(action: string, posts: { status: string }[]): string {
  const verb = ACTION_VERBS[action]
  if (posts.length === 1) return `A post that is ${posts[0].status.replaceAll('_', ' ')} cannot be ${verb}.`
  return `Nothing was ${verb}.`
}

const ZERO_TIME = (() => {
  const zero = new Date(Date.UTC(2000, 0, 1))
  zero.setUTCFullYear(1)
  return zero.getTime()
})()

const DATE_TIME =
  /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d+))?)?)?\s*(Z|[+-]\d{2}:?\d{2}|[+-]\d{2})?$/i

// Parses the date-time formats PocketBase accepted for a date field; null when unparseable or zero.
export function parseDateTime(value: string): Date | null {
  const trimmed = value.trim()
  if (trimmed === '') return null
  const match = DATE_TIME.exec(trimmed)
  let time: number
  if (match) {
    const [, y, mo, d, h = '0', mi = '0', s = '0', fraction = '', zone] = match
    const millis = Number(fraction.slice(0, 3).padEnd(3, '0'))
    const date = new Date(Date.UTC(Number(y), Number(mo) - 1, Number(d), Number(h), Number(mi), Number(s), millis))
    date.setUTCFullYear(Number(y))
    if (date.getUTCMonth() !== Number(mo) - 1 || date.getUTCDate() !== Number(d) || Number(h) > 23 || Number(mi) > 59 || Number(s) > 59) {
      return null
    }
    time = date.getTime() - zoneOffsetMinutes(zone) * 60_000
  } else {
    if (!/[a-z]/i.test(trimmed)) return null
    time = Date.parse(trimmed)
  }
  return Number.isNaN(time) || time === ZERO_TIME ? null : new Date(time)
}

function zoneOffsetMinutes(zone: string | undefined): number {
  if (!zone || zone.toUpperCase() === 'Z') return 0
  const digits = zone.slice(1).replace(':', '')
  const minutes = Number(digits.slice(0, 2)) * 60 + Number(digits.slice(2) || '0')
  return zone[0] === '-' ? -minutes : minutes
}

// Go's url.ParseRequestURI plus the scheme and host check: a full http(s) URL with a host.
export function isLiveURL(value: string): boolean {
  // deno-lint-ignore no-control-regex
  if (/[\x00-\x1f\x7f]/.test(value) || !/^https?:\/\//i.test(value)) return false
  try {
    const url = new URL(value)
    return (url.protocol === 'http:' || url.protocol === 'https:') && url.hostname !== ''
  } catch {
    return false
  }
}
