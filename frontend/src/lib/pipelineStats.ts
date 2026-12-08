import type { PipelineItem, PipelineStage } from '../types/pipeline'
import { DUE_DAYS } from './proposalDetails'

const CLOSED = { won: 'won', lost: 'lost' } as const

/** `₹51.6L`, `₹2.4Cr`, `₹8.5K` — the full amount goes in the tooltip. */
export const shortINR = (n: number): string => {
  const abs = Math.abs(n)
  // 3 significant digits, trailing zeros dropped: 51.6, 8.57, 4.48, 120
  const fmt = (v: number) => String(Number(v.toFixed(Math.abs(v) >= 100 ? 0 : Math.abs(v) >= 10 ? 1 : 2)))
  if (abs >= 1e7) return `₹${fmt(n / 1e7)}Cr`
  if (abs >= 1e5) return `₹${fmt(n / 1e5)}L`
  if (abs >= 1e3) return `₹${fmt(n / 1e3)}K`
  return `₹${Math.round(n)}`
}

export interface StageShare {
  slug: string
  name: string
  amount: number
  count: number
}

export interface SummaryBucket {
  amount: number
  count: number
  /** Per stage, largest amount first; stages without deals are left out */
  byStage: StageShare[]
}

export interface PipelineSummary {
  active: SummaryBucket
  won: SummaryBucket
  lost: SummaryBucket
  /** Won ÷ closed deals, as a whole percent; null until a deal is closed */
  winRate: number | null
}

const bucket = (deals: PipelineItem[], stages: PipelineStage[]): SummaryBucket => {
  const byStage = new Map<string, StageShare>()
  deals.forEach((d) => {
    const share = byStage.get(d.stage) ?? {
      slug: d.stage,
      name: stages.find((s) => s.slug === d.stage)?.name ?? d.stage.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()),
      amount: 0,
      count: 0,
    }
    share.amount += Number(d.amount) || 0
    share.count += 1
    byStage.set(d.stage, share)
  })
  return {
    amount: deals.reduce((sum, d) => sum + (Number(d.amount) || 0), 0),
    count: deals.length,
    byStage: [...byStage.values()].sort((a, b) => b.amount - a.amount || b.count - a.count),
  }
}

/** Active / won / lost totals with counts, per-stage split and win rate. */
export const pipelineSummary = (deals: PipelineItem[], stages: PipelineStage[]): PipelineSummary => {
  const won = deals.filter((d) => d.stage === CLOSED.won)
  const lost = deals.filter((d) => d.stage === CLOSED.lost)
  const active = deals.filter((d) => d.stage !== CLOSED.won && d.stage !== CLOSED.lost)
  const closed = won.length + lost.length
  return {
    active: bucket(active, stages),
    won: bucket(won, stages),
    lost: bucket(lost, stages),
    winRate: closed ? Math.round((won.length / closed) * 100) : null,
  }
}

/** The "All deals" filter value each summary chip toggles. */
export const SUMMARY_FILTERS = { active: 'Open deals', won: 'Won deals', lost: 'Lost deals' } as const

export interface ProposalTiming {
  sentDaysAgo: number
  dueInDays: number
  /** ok: plenty of time · soon: a week or less left · overdue: past the response window */
  tone: 'ok' | 'soon' | 'overdue'
  label: string
}

const DAY = 24 * 60 * 60 * 1000

/** How long ago a proposal went out and how long the client has left to respond.
 *  A proposal's own status wins over the day count: expired is overdue, and a
 *  signed / rejected / unsent one has no response window. */
export const proposalTiming = (sentAt?: string | null, now: Date = new Date(), status?: string): ProposalTiming | null => {
  if (!sentAt || (status && ['signed', 'rejected', 'draft', 'pending_approval'].includes(status))) return null
  const sent = new Date(sentAt)
  if (isNaN(sent.getTime())) return null
  const sentDaysAgo = Math.max(0, Math.floor((now.getTime() - sent.getTime()) / DAY))
  const dueInDays = DUE_DAYS - sentDaysAgo
  const tone = dueInDays < 0 ? 'overdue' : dueInDays <= 7 ? 'soon' : 'ok'
  const sentLabel = sentDaysAgo === 0 ? 'Sent today' : `Sent ${sentDaysAgo}d ago`
  const dueLabel = dueInDays < 0 ? `overdue by ${-dueInDays}d` : dueInDays === 0 ? 'due today' : `due in ${dueInDays}d`
  if (status === 'expired') return { sentDaysAgo, dueInDays: Math.min(dueInDays, -1), tone: 'overdue', label: `${sentLabel} · expired` }
  return { sentDaysAgo, dueInDays, tone, label: `${sentLabel} · ${dueLabel}` }
}

export interface ColumnStats {
  count: number
  total: number
  average: number
  largest: { title: string; amount: number } | null
}

/** Numbers behind a column's total, for its hover breakdown. */
export const columnStats = (deals: PipelineItem[]): ColumnStats => {
  const amounts = deals.map((d) => Number(d.amount) || 0)
  const total = amounts.reduce((a, b) => a + b, 0)
  const top = deals.reduce<PipelineItem | null>((best, d) => ((Number(d.amount) || 0) > (Number(best?.amount) || 0) ? d : best), null)
  return {
    count: deals.length,
    total,
    average: deals.length ? total / deals.length : 0,
    largest: top && Number(top.amount) > 0 ? { title: top.title, amount: Number(top.amount) } : null,
  }
}

/** A column's cards, highest amount first when sorting is on (otherwise as loaded). */
export const orderStageDeals = (deals: PipelineItem[], byAmount: boolean): PipelineItem[] =>
  byAmount ? [...deals].sort((a, b) => (Number(b.amount) || 0) - (Number(a.amount) || 0)) : deals
