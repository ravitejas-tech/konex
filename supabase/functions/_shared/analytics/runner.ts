import { env } from '../env.ts'
import { InstagramClient } from './instagram.ts'
import { beginAnalyticsSync, endAnalyticsSync, watchAnalyticsSync } from './lock.ts'
import { newestWorkingSync, postgresAnalyticsStore } from './store.ts'
import { type AnalyticsClients, analyticsSyncInterval, isSyncDue, syncConnections, syncMaxAge } from './sync.ts'
import { YouTubeClient } from './youtube.ts'

const INSIGHTS_BUDGET_MS = 100_000

export function analyticsClients(signal?: AbortSignal): AnalyticsClients {
  return {
    instagram: new InstagramClient({ signal }),
    youtube: new YouTubeClient({ signal }),
    googleClientID: env('GMAIL_CLIENT_ID'),
    googleClientSecret: env('GMAIL_CLIENT_SECRET'),
  }
}

export async function runLockedAnalyticsSync(runID: string): Promise<void> {
  const controller = new AbortController()
  const stopWatching = watchAnalyticsSync(runID, controller)
  try {
    await syncConnections(postgresAnalyticsStore, analyticsClients(controller.signal), {
      signal: controller.signal,
      insightsDeadline: Date.now() + INSIGHTS_BUDGET_MS,
    })
  } finally {
    stopWatching()
    await endAnalyticsSync(runID)
  }
}

export async function runScheduledAnalyticsSync(): Promise<void> {
  const interval = analyticsSyncInterval(env('ANALYTICS_SYNC_INTERVAL'))
  if (interval <= 0) return
  if (!isSyncDue(await newestWorkingSync(), syncMaxAge(interval))) return
  const runID = await beginAnalyticsSync()
  if (!runID) return
  await runLockedAnalyticsSync(runID)
}
