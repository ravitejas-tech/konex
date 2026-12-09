import { StatusPill } from '../../components/ui'
import { dateTime, parseDate, shortTime } from '../../lib/format'
import type { Tone } from '../../lib/tones'
import type { ContactShare, SharePerson, ShareStatus } from '../../types'

export const SHARE_STATUS: Record<ShareStatus, { label: string; tone: Tone }> = {
  pending: { label: 'Waiting', tone: 'butter' },
  accepted: { label: 'Accepted', tone: 'mint' },
  declined: { label: 'Declined', tone: 'muted' },
  cancelled: { label: 'Cancelled', tone: 'muted' },
}

export const SECTION_LABEL = 'text-xs font-extrabold uppercase tracking-[.06em] text-muted-foreground'

export function ShareStatusPill({ status }: { status: ShareStatus }) {
  const { label, tone } = SHARE_STATUS[status] ?? { label: status, tone: 'muted' as Tone }
  return <StatusPill tone={tone}>{label}</StatusPill>
}

export function personName(person: SharePerson | null | undefined): string {
  return person?.name?.trim() || person?.email || 'Someone'
}

export function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] || name
}

export function sentWhen(value?: string | null): string {
  const date = parseDate(value)
  if (!date) return ''
  return date.toDateString() === new Date().toDateString() ? `Today, ${shortTime(value)}` : dateTime(value)
}

export function receivedResult(share: ContactShare): string {
  if (share.status === 'accepted') {
    const added = share.added > 0 ? `${share.added.toLocaleString()} added` : 'Nothing new added'
    return share.skipped > 0 ? `${added}, ${share.skipped.toLocaleString()} you already had` : added
  }
  if (share.status === 'cancelled') return `Cancelled by ${firstName(personName(share.sender_user))}`
  return ''
}

export function sentResult(share: ContactShare): string {
  const to = firstName(personName(share.recipient_user))
  if (share.status === 'pending') return `${to} hasn't answered yet`
  if (share.status === 'accepted') return `${share.added.toLocaleString()} added`
  return ''
}
