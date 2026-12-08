import { assertEquals } from '@std/assert'
import { budgetFor, capMessage, envUSD, monthStart } from './budget.ts'

Deno.test('budget limits come from the environment with safe fallbacks', () => {
  Deno.env.set('TEST_USD', '0.10')
  assertEquals(envUSD('TEST_USD', 20), 0.1)
  for (const bad of ['-1', 'abc', '']) {
    Deno.env.set('TEST_USD', bad)
    assertEquals(envUSD('TEST_USD', 20), 20)
  }
  Deno.env.delete('TEST_USD')
})

Deno.test('caps refuse a request over the per-request limit or the remaining month', () => {
  Deno.env.set('HIGGSFIELD_MONTHLY_BUDGET_USD', '0.10')
  Deno.env.set('HIGGSFIELD_MAX_REQUEST_USD', '0.08')
  const budget = budgetFor(0.06)
  assertEquals(budget, { monthly_limit: 0.1, max_request: 0.08, spent: 0.06, remaining: 0.04 })
  assertEquals(capMessage(0.09, budgetFor(0)), 'This visual costs $0.090, above the $0.08 limit per request. Pick a cheaper option.')
  assertEquals(capMessage(0.05, budget), "This visual costs $0.050 but only $0.040 of this month's $0.10 budget is left.")
  assertEquals(capMessage(0.05, budgetFor(0)), null)
  assertEquals(budgetFor(0.5).remaining, 0)
  Deno.env.delete('HIGGSFIELD_MONTHLY_BUDGET_USD')
  Deno.env.delete('HIGGSFIELD_MAX_REQUEST_USD')
})

Deno.test('the budget month starts on the first day in UTC', () => {
  assertEquals(monthStart(new Date('2026-12-08T23:30:00-05:00')).toISOString(), '2026-12-01T00:00:00.000Z')
})
