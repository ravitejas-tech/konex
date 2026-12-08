import type { Db } from '../db.ts'
import { env } from '../env.ts'
import { DECIMAL } from './higgsfield.ts'

export interface VisualBudget {
  monthly_limit: number
  max_request: number
  spent: number
  remaining: number
}

export function envUSD(name: string, fallback: number): number {
  const raw = env(name)
  if (DECIMAL.test(raw) && Number(raw) >= 0) return Number(raw)
  return fallback
}

export function monthStart(now = new Date()): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1))
}

export async function monthlySpend(db: Db): Promise<number> {
  const rows = await db<{ total: number | null }[]>`
    select sum(estimate_usd)::double precision as total
    from public.visual_generations
    where status in ('queued', 'completed') and created >= ${monthStart()}
  `
  return rows[0]?.total ?? 0
}

export function budgetFor(spent: number): VisualBudget {
  const monthlyLimit = envUSD('HIGGSFIELD_MONTHLY_BUDGET_USD', 20)
  return {
    monthly_limit: monthlyLimit,
    max_request: envUSD('HIGGSFIELD_MAX_REQUEST_USD', 2),
    spent: Math.round(spent * 1000) / 1000,
    remaining: Math.max(0, Math.round((monthlyLimit - spent) * 1000) / 1000),
  }
}

export async function currentBudget(db: Db): Promise<VisualBudget> {
  return budgetFor(await monthlySpend(db))
}

export function capMessage(usd: number, budget: VisualBudget): string | null {
  if (usd > budget.max_request) {
    return `This visual costs $${usd.toFixed(3)}, above the $${budget.max_request.toFixed(2)} limit per request. Pick a cheaper option.`
  }
  if (usd > budget.remaining) {
    return `This visual costs $${usd.toFixed(3)} but only $${budget.remaining.toFixed(3)} of this month's $${
      budget.monthly_limit.toFixed(2)
    } budget is left.`
  }
  return null
}
