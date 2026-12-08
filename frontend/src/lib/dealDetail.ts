import type { PipelineActivity, PipelineItem, PipelineTask } from '../types/pipeline'
import { parseUtcDate, formatDate } from '../utils/date'
import { sourceDisplay, moneyTone, MONEY_TEXT } from './dealCard'
import { shortINR } from './pipelineStats'

const DAY = 24 * 60 * 60 * 1000

/** Whole days since the deal entered its current stage (last stage move, else creation). */
export const daysInStage = (deal: PipelineItem, activities: PipelineActivity[], now: Date = new Date()): number | null => {
  const moved = activities
    .filter((a) => a.type === 'stage_moved' && a.new_value === deal.stage)
    .map((a) => parseUtcDate(a.created)?.getTime() ?? 0)
  const since = moved.length ? Math.max(...moved) : parseUtcDate(deal.created)?.getTime()
  return since ? Math.max(0, Math.floor((now.getTime() - since) / DAY)) : null
}

/** "just now", "5m ago", "3h ago", "2d ago", then the date. */
export const relativeTime = (iso?: string | null, now: Date = new Date()): string => {
  const d = parseUtcDate(iso)
  if (!d) return '—'
  const s = Math.round((now.getTime() - d.getTime()) / 1000)
  if (s < 60) return 'just now'
  if (s < 3600) return `${Math.floor(s / 60)}m ago`
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`
  if (s < 7 * 86400) return `${Math.floor(s / 86400)}d ago`
  return formatDate(iso, { month: 'short', day: 'numeric', year: 'numeric' })
}

/** The earliest-due open task (tasks without a due date come last). */
export const nextOpenTask = (tasks: PipelineTask[]): PipelineTask | null => {
  const open = tasks.filter((t) => !t.is_done)
  if (!open.length) return null
  return [...open].sort((a, b) => {
    const da = parseUtcDate(a.due_date)?.getTime() ?? Infinity
    const db = parseUtcDate(b.due_date)?.getTime() ?? Infinity
    return da - db
  })[0]
}

export const isOverdue = (iso?: string | null, now: Date = new Date()) => {
  const d = parseUtcDate(iso)
  return !!d && d.getTime() < now.getTime()
}

/** Timeline filters and the activity types each one shows. */
export const TIMELINE_FILTERS = {
  all: { label: 'All', types: null },
  notes: { label: 'Notes', types: ['note_added'] },
  emails: { label: 'Emails', types: ['email_sent', 'email_received'] },
  stages: { label: 'Stage changes', types: ['stage_moved', 'closed_won', 'closed_lost', 'created'] },
  tasks: { label: 'Tasks', types: ['task_added', 'task_done'] },
} as const
export type TimelineFilter = keyof typeof TIMELINE_FILTERS

export const filterTimeline = (activities: PipelineActivity[], filter: TimelineFilter) => {
  const types = TIMELINE_FILTERS[filter].types as readonly string[] | null
  return types ? activities.filter((a) => types.includes(a.type)) : activities
}

export const countTimeline = (activities: PipelineActivity[]) =>
  Object.fromEntries(
    (Object.keys(TIMELINE_FILTERS) as TimelineFilter[]).map((k) => [k, filterTimeline(activities, k).length]),
  ) as Record<TimelineFilter, number>

/** Expected close date with how far away it is. */
export const closeCountdown = (iso?: string | null, now: Date = new Date()) => {
  const d = parseUtcDate(iso)
  if (!d) return null
  const days = Math.ceil((d.getTime() - now.getTime()) / DAY)
  return {
    date: formatDate(iso, { month: 'short', day: 'numeric', year: 'numeric' }),
    hint: days < 0 ? `passed ${-days}d ago` : days === 0 ? 'today' : `in ${days}d`,
    tone: days < 0 ? 'overdue' : days <= 7 ? 'soon' : 'ok',
  } as const
}

export interface DetailRow {
  label: string
  value: string
  href?: string
}

const day = (iso?: string | null) => (iso ? formatDate(iso, { month: 'short', day: 'numeric', year: 'numeric' }) : '')

/** Deal facts that have a value — nothing is shown as "Not set". */
export const dealDetailRows = (deal: PipelineItem): DetailRow[] => {
  const source = sourceDisplay(deal.source)
  const rows: (DetailRow | null)[] = [
    deal.industry ? { label: 'Industry', value: deal.industry } : null,
    deal.client_type ? { label: 'Category', value: deal.client_type } : null,
    deal.competitors ? { label: 'Competitors', value: deal.competitors } : null,
    deal.project_start_date ? { label: 'Project start', value: day(deal.project_start_date) } : null,
    deal.deployment_target ? { label: 'Deployment target', value: day(deal.deployment_target) } : null,
    deal.subscription_start_date ? { label: 'Subscription start', value: day(deal.subscription_start_date) } : null,
    deal.subscription_end_date ? { label: 'Subscription end', value: day(deal.subscription_end_date) } : null,
    source ? { label: 'Source', value: source.label, href: source.href } : null,
  ]
  return rows.filter((r): r is DetailRow => !!r)
}

export interface KeyStat {
  label: string
  value: string
  hint?: string
  /** Text colour class; plain foreground when absent */
  tone?: string
}

const inr = (n: number, currency = 'INR') => new Intl.NumberFormat('en-IN', { style: 'currency', currency: currency || 'INR' }).format(n)

/** The deal page's key numbers — only those with a value (no ₹0, no "Not set"). */
export const dealKeyStats = (
  deal: PipelineItem,
  ctx: { stageName?: string; stageDays: number | null; nextTask: PipelineTask | null },
): KeyStat[] => {
  const tone = moneyTone(deal.stage)
  const amount = Number(deal.amount) || 0
  const probability = Number(deal.win_probability) || 0
  const stats: KeyStat[] = []
  if (amount > 0) {
    stats.push({
      label: tone === 'won' ? 'Won value' : tone === 'lost' ? 'Lost value' : 'Deal value',
      value: inr(amount, deal.currency),
      hint: shortINR(amount),
      tone: MONEY_TEXT[tone],
    })
  }
  if (tone === 'active' && probability > 0) stats.push({ label: 'Win probability', value: `${probability}%` })
  if (ctx.stageDays !== null) {
    const stuck = tone === 'active' && ctx.stageDays > 30
    stats.push({
      label: `In ${ctx.stageName || 'this stage'}`,
      value: ctx.stageDays === 0 ? 'Today' : `${ctx.stageDays} ${ctx.stageDays === 1 ? 'day' : 'days'}`,
      hint: stuck ? 'No move for over a month' : undefined,
      tone: stuck ? 'text-amber-400' : undefined,
    })
  }
  if (ctx.nextTask) {
    const due = ctx.nextTask.due_date
    stats.push({
      label: 'Next task',
      value: ctx.nextTask.title,
      hint: due ? `Due ${formatDate(due, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}` : 'No due date',
      tone: isOverdue(due) ? 'text-rose-400' : undefined,
    })
  }
  return stats
}
