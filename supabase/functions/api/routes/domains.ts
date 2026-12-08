import { Hono } from 'hono'
import { type AppEnv, assertModule, currentUser, requireAuth } from '../../_shared/auth.ts'
import { findById, sql } from '../../_shared/db.ts'
import { pbDate } from '../../_shared/format.ts'
import { badRequest, internal, notFound } from '../../_shared/http.ts'
import { dohResolver } from '../../_shared/email/dns.ts'
import { type DomainCheckResult, isSingleDnsLabel, normalizeDomain, runDomainChecks } from '../../_shared/email/domain-check.ts'

const CHECK_TIMEOUT_MS = 12_000

export const domains = new Hono<AppEnv>({ strict: false })

domains.post('/api/domains/:id/check', requireAuth, async (c) => {
  assertModule(currentUser(c), 'domains')
  const record = await findById<{ id: string; domain: string; dkim_selector: string }>(sql, 'domains', c.req.param('id'))
  if (!record) throw notFound('Domain not found.')

  const domain = normalizeDomain(record.domain)
  if (domain === '') throw badRequest('Domain record has no valid domain name.')
  const selector = record.dkim_selector.trim() || 'google'
  if (!isSingleDnsLabel(selector)) throw badRequest('DKIM selector must be a single DNS label.')

  let result: DomainCheckResult
  try {
    result = await runDomainChecks(dohResolver(AbortSignal.timeout(CHECK_TIMEOUT_MS)), domain, selector)
  } catch (err) {
    throw internal('Domain DNS checks could not be completed.', err)
  }

  try {
    const [row] = await sql<Record<string, unknown>[]>`
      update public.domains
      set ${sql({ domain, ...result, last_checked_at: new Date().toISOString() })}
      where id = ${record.id}
      returning *
    `
    if (!row) throw new Error('domain disappeared')
    return c.json({ ...row, created: pbDate(row.created as Date) })
  } catch (err) {
    throw internal('Could not save domain DNS check results.', err)
  }
})
