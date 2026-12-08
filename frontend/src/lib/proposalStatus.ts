import type { ProposalStatus } from '../types'

/** Chip classes for the built-in statuses. Custom statuses fall back to a
 *  neutral accent chip so any user-defined status still renders sensibly. */
const SYSTEM_CHIPS: Record<string, string> = {
  draft: 'bg-muted text-muted-foreground',
  sent: 'chip-primary',
  signed: 'chip-accent',
  rejected: 'chip-destructive',
  expired: 'bg-muted text-muted-foreground',
}

const CUSTOM_CHIP = 'bg-accent/60 text-accent-foreground border border-border'

export const statusChip = (slug: ProposalStatus): string => SYSTEM_CHIPS[slug] ?? CUSTOM_CHIP

/** Fallback label when the server hasn't resolved one (e.g. optimistic render). */
export const statusLabel = (slug: ProposalStatus, label?: string): string =>
  label || slug.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())

/** Statuses that end the negotiation — no reminders, no expiry. */
export const CLOSED_STATUSES = ['draft', 'signed', 'rejected', 'expired']

export const isOpenStatus = (slug: ProposalStatus) => !CLOSED_STATUSES.includes(slug)
