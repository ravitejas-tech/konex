import type { PipelineItem } from '../types/pipeline'

/** What a card focuses on: early stages the opportunity, proposal stages the proposal, closed the outcome. */
export type DealPhase = 'early' | 'proposal' | 'won' | 'lost'

const PROPOSAL_STAGES = ['proposal_sent', 'negotiation']

export const dealPhase = (stage: string): DealPhase => {
  if (stage === 'won' || stage === 'closed_won') return 'won'
  if (stage === 'lost' || stage === 'closed_lost') return 'lost'
  if (PROPOSAL_STAGES.includes(stage)) return 'proposal'
  return 'early'
}

/** A source URL as its site name (`facebook.com`) with the link; other sources as they are. */
export const sourceDisplay = (source?: string | null): { label: string; href?: string } | null => {
  const raw = source?.trim()
  if (!raw) return null
  if (/^https?:\/\//i.test(raw) || /^www\./i.test(raw)) {
    try {
      const url = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`)
      return { label: url.hostname.replace(/^www\./i, ''), href: url.href }
    } catch {
      return { label: raw }
    }
  }
  return { label: raw }
}

/** `SA` for "sakshi", `RL` for "Rohan Lamghare". */
export const initials = (name?: string | null): string => {
  const parts = (name || '').trim().split(/[\s._-]+/).filter(Boolean)
  if (!parts.length) return '?'
  return (parts.length === 1 ? parts[0].slice(0, 2) : parts[0][0] + parts[1][0]).toUpperCase()
}

/** Expected close date with how close it is; overdue once the date has passed. */
export const closeDateInfo = (iso?: string | null, now: Date = new Date()) => {
  if (!iso) return null
  const d = new Date(iso)
  if (isNaN(d.getTime())) return null
  const days = Math.ceil((d.getTime() - now.getTime()) / (24 * 60 * 60 * 1000))
  const date = d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
  return {
    label: days < 0 ? `Close date passed (${date})` : days === 0 ? 'Closes today' : `Close by ${date}`,
    tone: days < 0 ? 'overdue' : days <= 7 ? 'soon' : 'ok',
  } as const
}

/** The deal's category, unless it only repeats one of its tags. */
export const distinctCategory = (deal: Pick<PipelineItem, 'client_type' | 'tags'>): string | null => {
  const category = deal.client_type?.trim()
  if (!category) return null
  const tags = (deal.tags || '').split(',').map((t) => t.trim().toLowerCase())
  return tags.includes(category.toLowerCase()) ? null : category
}

export const dealAddress = (deal: Pick<PipelineItem, 'address' | 'city' | 'state' | 'country'>): string | null =>
  deal.address?.trim() || [deal.city, deal.state, deal.country].filter((v) => v && v.trim()).join(', ') || null

/** Money colour by meaning — open pipeline blue, won green, lost red — used on cards,
 *  the list view, column totals and the summary chips so they always agree. */
export type MoneyTone = 'active' | 'won' | 'lost'

export const moneyTone = (stage: string): MoneyTone => {
  const phase = dealPhase(stage)
  return phase === 'won' || phase === 'lost' ? phase : 'active'
}

export const MONEY_TEXT: Record<MoneyTone, string> = {
  active: 'text-blue-400',
  won: 'text-emerald-400',
  lost: 'text-rose-400',
}

/** Card value box tint (no outline) */
export const MONEY_TINT: Record<MoneyTone, string> = {
  active: 'bg-blue-500/[0.07]',
  won: 'bg-emerald-500/[0.07]',
  lost: 'bg-rose-500/[0.07]',
}

/** List-view amount pill */
export const MONEY_PILL: Record<MoneyTone, string> = {
  active: 'text-blue-400 bg-blue-500/10 border border-blue-500/20 hover:bg-blue-500/20 hover:border-blue-500/40',
  won: 'text-emerald-400 bg-emerald-500/10 border border-emerald-500/20 hover:bg-emerald-500/20 hover:border-emerald-500/40',
  lost: 'text-red-400 bg-red-500/10 border border-red-500/20 hover:bg-red-500/20 hover:border-red-500/40',
}

/** Column header total */
export const MONEY_BADGE: Record<MoneyTone, string> = {
  active: 'text-blue-400 bg-blue-500/15 border border-blue-500/30 hover:bg-blue-400 hover:text-blue-950 hover:border-blue-300 hover:shadow-[0_0_15px_rgba(96,165,250,0.6)]',
  won: 'text-emerald-400 bg-emerald-500/15 border border-emerald-500/30 hover:bg-emerald-400 hover:text-emerald-950 hover:border-emerald-300 hover:shadow-[0_0_15px_rgba(52,211,153,0.6)]',
  lost: 'text-red-400 bg-red-500/15 border border-red-500/30 hover:bg-red-400 hover:text-red-950 hover:border-red-300 hover:shadow-[0_0_15px_rgba(248,113,113,0.6)]',
}
