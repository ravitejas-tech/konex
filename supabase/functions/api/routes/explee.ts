import { Hono } from 'hono'
import { type AppEnv, assertModule, requireAuth } from '../../_shared/auth.ts'
import { requireCronSecret, runInBackground } from '../../_shared/cron.ts'
import {
  currentExpleeSyncStatus,
  ExpleeNotConfiguredError,
  ExpleeSyncFailedError,
  ExpleeSyncRunningError,
  runExpleeSync,
  runScheduledExpleeSync,
} from '../../_shared/explee/sync.ts'
import { ApiError, conflict, unavailable } from '../../_shared/http.ts'
import { sentenize } from '../../_shared/pipeline/values.ts'

export const explee = new Hono<AppEnv>({ strict: false })

explee.get('/api/explee/status', requireAuth, async (c) => {
  assertModule(c.get('user'), 'leads')
  return c.json(await currentExpleeSyncStatus())
})

explee.post('/api/explee/sync', requireAuth, async (c) => {
  assertModule(c.get('user'), 'leads')
  const outcome = runExpleeSync()
  runInBackground('explee sync', () => outcome.catch(() => undefined))
  try {
    return c.json(await outcome)
  } catch (err) {
    if (err instanceof ExpleeNotConfiguredError) throw unavailable('Explee is not configured on the server (EXPLEE_API_KEY).')
    if (err instanceof ExpleeSyncRunningError) throw conflict('An Explee sync is already running.')
    if (err instanceof ExpleeSyncFailedError) throw new ApiError(502, sentenize(`Explee sync failed: ${err.message}`), {}, err)
    throw err
  }
})

explee.post('/api/internal/cron/explee-sync', requireCronSecret, (c) => {
  runInBackground('explee sync', runScheduledExpleeSync)
  return c.json({ ok: true }, 202)
})
