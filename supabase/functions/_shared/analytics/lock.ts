import { sql } from '../db.ts'

const HEARTBEAT_MS = 1_000
const STALE = '30 seconds'

export async function beginAnalyticsSync(): Promise<string | null> {
  const runID = crypto.randomUUID()
  const rows = await sql`
    update public.analytics_sync_state
    set run_id = ${runID}, started_at = now(), heartbeat_at = now(), cancel_requested = false
    where id = 1 and (run_id is null or heartbeat_at < now() - ${STALE}::interval)
    returning run_id
  `
  return rows.length === 1 ? runID : null
}

export async function endAnalyticsSync(runID: string): Promise<void> {
  await sql`
    update public.analytics_sync_state set run_id = null, cancel_requested = false
    where id = 1 and run_id = ${runID}
  `
}

export async function analyticsSyncRunning(): Promise<boolean> {
  const rows = await sql<{ running: boolean }[]>`
    select run_id is not null and heartbeat_at >= now() - ${STALE}::interval as running
    from public.analytics_sync_state where id = 1
  `
  return rows[0]?.running ?? false
}

export function watchAnalyticsSync(runID: string, controller: AbortController): () => void {
  let busy = false
  const timer = setInterval(async () => {
    if (busy || controller.signal.aborted) return
    busy = true
    try {
      const rows = await sql<{ cancel_requested: boolean }[]>`
        update public.analytics_sync_state set heartbeat_at = now()
        where id = 1 and run_id = ${runID}
        returning cancel_requested
      `
      if (rows.length === 0 || rows[0].cancel_requested) controller.abort()
    } catch (err) {
      console.warn('analytics sync heartbeat failed', err instanceof Error ? err.message : err)
    } finally {
      busy = false
    }
  }, HEARTBEAT_MS)
  return () => clearInterval(timer)
}

export async function stopAnalyticsSync(timeoutMs: number): Promise<boolean> {
  const requested = await sql`
    update public.analytics_sync_state set cancel_requested = true
    where id = 1 and run_id is not null and heartbeat_at >= now() - ${STALE}::interval
    returning run_id
  `
  if (requested.length === 0) return true
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 250))
    if (!(await analyticsSyncRunning())) return true
  }
  return false
}
