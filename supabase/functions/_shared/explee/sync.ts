import { type Db, type Row, sql } from '../db.ts'
import { env } from '../env.ts'
import { ExpleeClient, type ExpleeHotLead, type ExpleeThread, isExpleeNotFound, messageOf } from './client.ts'
import { expleeSyncInterval } from './interval.ts'
import { changedValues, EXPLEE_SOURCE, mergeHotLead, messageValues } from './leads.ts'
import { trimSpace } from '../pipeline/values.ts'

export interface ExpleeSyncResult {
  hot_leads: number
  leads_created: number
  leads_updated: number
  deals_created: number
  messages_added: number
  timeline_entries: number
  errors: string[]
}

export interface ExpleeSyncStatus {
  configured: boolean
  running: boolean
  last_run_at: string | null
  last_result: ExpleeSyncResult | null
  last_error: string
  interval_minutes: number
}

export class ExpleeNotConfiguredError extends Error {
  constructor() {
    super('Explee is not configured: set EXPLEE_API_KEY')
  }
}

export class ExpleeSyncRunningError extends Error {
  constructor() {
    super('an Explee sync is already running')
  }
}

export class ExpleeSyncFailedError extends Error {}

const STALE_RUN = '10 minutes'

export function expleeClientFromEnv(): ExpleeClient | null {
  const key = env('EXPLEE_API_KEY')
  return key === '' ? null : new ExpleeClient(env('EXPLEE_BASE_URL'), key)
}

export function syncIntervalMs(): number {
  return expleeSyncInterval(env('EXPLEE_SYNC_INTERVAL'))
}

export function emptyResult(): ExpleeSyncResult {
  return { hot_leads: 0, leads_created: 0, leads_updated: 0, deals_created: 0, messages_added: 0, timeline_entries: 0, errors: [] }
}

export async function currentExpleeSyncStatus(): Promise<ExpleeSyncStatus> {
  const [state] = await sql<{ running: boolean; last_run_at: Date | null; last_result: ExpleeSyncResult | null; last_error: string }[]>`
    select running and started_at > now() - ${STALE_RUN}::interval as running, last_run_at, last_result, last_error
    from private.explee_sync_state
  `
  return {
    configured: expleeClientFromEnv() !== null,
    running: state?.running ?? false,
    last_run_at: state?.last_run_at ? state.last_run_at.toISOString() : null,
    last_result: state?.last_result ?? null,
    last_error: state?.last_error ?? '',
    interval_minutes: Math.trunc(syncIntervalMs() / 60_000),
  }
}

async function startRun(): Promise<string | null> {
  const [row] = await sql<{ run_id: string }[]>`
    update private.explee_sync_state
    set running = true, run_id = gen_random_uuid(), started_at = now()
    where not running or started_at is null or started_at <= now() - ${STALE_RUN}::interval
    returning run_id
  `
  return row?.run_id ?? null
}

async function finishRun(runId: string, result: ExpleeSyncResult, error: string): Promise<void> {
  await sql`
    update private.explee_sync_state
    set running = case when run_id = ${runId} then false else running end,
        last_run_at = now(),
        last_result = ${sql.json(JSON.parse(JSON.stringify(result)))},
        last_error = ${error}
  `
}

export async function runExpleeSync(): Promise<ExpleeSyncResult> {
  const client = expleeClientFromEnv()
  if (!client) throw new ExpleeNotConfiguredError()
  const runId = await startRun()
  if (!runId) throw new ExpleeSyncRunningError()
  const result = emptyResult()
  let error = ''
  try {
    await syncExplee(client, result)
  } catch (err) {
    error = messageOf(err)
  }
  await finishRun(runId, result, error)
  if (error !== '') throw new ExpleeSyncFailedError(error)
  return result
}

export async function claimScheduledSync(intervalMs: number): Promise<boolean> {
  const rows = await sql`
    update private.explee_sync_state
    set scheduled_at = date_trunc('minute', now())
    where scheduled_at is null
       or date_trunc('minute', now()) - scheduled_at >= make_interval(secs => ${intervalMs / 1000}::float8)
    returning 1
  `
  return rows.length > 0
}

export async function runScheduledExpleeSync(): Promise<void> {
  const interval = syncIntervalMs()
  if (expleeClientFromEnv() === null || interval <= 0) return
  if (!(await claimScheduledSync(interval))) return
  try {
    await runExpleeSync()
  } catch (err) {
    if (err instanceof ExpleeSyncRunningError || err instanceof ExpleeNotConfiguredError) return
    console.error(`Explee sync failed: ${messageOf(err)}`)
  }
}

// Hot leads are tagged Hot, which puts them in the Outreach Pipeline through the leads trigger.
// Safe to run repeatedly: leads match on their Explee person id or email, messages on their Explee message id.
export async function syncExplee(client: ExpleeClient, result: ExpleeSyncResult): Promise<void> {
  const hotLeads = await client.hotLeads()
  for (const hot of hotLeads) {
    if (hot.erased || trimSpace(hot.person_id) === '' || trimSpace(hot.email) === '') continue
    result.hot_leads++
    try {
      await upsertExpleeLead(hot, result)
    } catch (err) {
      result.errors.push(`${hot.email}: ${messageOf(err)}`)
    }
  }

  // Keep every lead that ever came from Explee in sync, even once it leaves the hot feed.
  let leads: Row[]
  try {
    leads = await sql`
      select id, email, explee_person_id, explee_campaign_id from public.leads
      where explee_person_id <> '' and explee_campaign_id <> ''
      order by created, id
    `
  } catch (err) {
    throw new Error(`list Explee leads: ${messageOf(err)}`, { cause: err })
  }
  for (const lead of leads) {
    try {
      await syncExpleeThread(client, lead, result)
    } catch (err) {
      result.errors.push(`${lead.email}: ${messageOf(err)}`)
    }
  }
}

async function firstDealId(db: Db, leadId: string): Promise<string | null> {
  const [deal] = await db<{ id: string }[]>`select id from public.deals where lead = ${leadId} order by created, id limit 1`
  return deal?.id ?? null
}

async function findLead(hot: ExpleeHotLead): Promise<Row | null> {
  try {
    const [byPerson] = await sql`select * from public.leads where explee_person_id = ${hot.person_id} order by created, id limit 1`
    if (byPerson) return byPerson
    const email = trimSpace(hot.email).toLowerCase()
    const [byEmail] = await sql`select * from public.leads where lower(email) = ${email} order by created, id limit 1`
    return byEmail ?? null
  } catch (err) {
    throw new Error(`find lead: ${messageOf(err)}`, { cause: err })
  }
}

async function upsertExpleeLead(hot: ExpleeHotLead, result: ExpleeSyncResult): Promise<void> {
  const existing = await findLead(hot)
  const merge = mergeHotLead(existing, hot)
  if (!merge.created && Object.keys(merge.values).length === 0) return

  let dealCreated = false
  try {
    await sql.begin(async (tx) => {
      if (merge.alreadyQualified) await tx`select set_config('app.skip_lead_outreach', 'on', true)`
      const hadDeal = existing ? (await firstDealId(tx, String(existing.id))) !== null : false
      const [saved] = merge.created
        ? await tx<{ id: string }[]>`insert into public.leads ${tx(merge.values)} returning id`
        : await tx<{ id: string }[]>`update public.leads set ${tx(merge.values)} where id = ${String(existing!.id)} returning id`
      if (!merge.alreadyQualified && !hadDeal) dealCreated = (await firstDealId(tx, saved.id)) !== null
    })
  } catch (err) {
    throw new Error(`save lead: ${messageOf(err)}`, { cause: err })
  }
  if (merge.created) result.leads_created++
  else result.leads_updated++
  if (dealCreated) result.deals_created++
}

async function syncExpleeThread(client: ExpleeClient, lead: Row, result: ExpleeSyncResult): Promise<void> {
  const leadId = String(lead.id)
  let thread: ExpleeThread
  try {
    thread = await client.thread(String(lead.explee_campaign_id), String(lead.explee_person_id))
  } catch (err) {
    if (isExpleeNotFound(err)) return // the conversation is gone from Explee; keep what was synced
    throw err
  }
  if (thread.erased) return

  const messages = thread.messages.filter((message) => message.id !== '' && (message.type === 'sent' || message.type === 'reply'))
  const known = new Map<string, Row>()
  if (messages.length > 0) {
    const ids = [...new Set(messages.map((message) => message.id))]
    const rows = await sql`select * from public.lead_messages where source = ${EXPLEE_SOURCE} and external_id in ${sql(ids)}`
    for (const row of rows) known.set(String(row.external_id), row)
  }
  for (const message of messages) {
    const values = messageValues(message, leadId)
    const existing = known.get(message.id)
    try {
      if (!existing) {
        const [inserted] = await sql`
          insert into public.lead_messages ${sql({ source: EXPLEE_SOURCE, external_id: message.id, ...values })} returning *
        `
        known.set(message.id, inserted)
        result.messages_added++
        continue
      }
      const changes = changedValues(existing, values)
      if (Object.keys(changes).length === 0) continue
      const [updated] = await sql`update public.lead_messages set ${sql(changes)} where id = ${String(existing.id)} returning *`
      known.set(message.id, updated)
    } catch (err) {
      throw new Error(`save message ${message.id}: ${messageOf(err)}`, { cause: err })
    }
  }

  const dealId = await firstDealId(sql, leadId)
  if (dealId === null) return
  const [mirrored] = await sql<{ added: number }[]>`select private.mirror_lead_messages_to_deal(${dealId}) as added`
  result.timeline_entries += mirrored?.added ?? 0
}
