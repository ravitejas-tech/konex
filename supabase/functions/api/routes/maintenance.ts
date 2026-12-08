import { Hono } from 'hono'
import type { AppEnv } from '../../_shared/auth.ts'
import { requireCronSecret, runInBackground } from '../../_shared/cron.ts'
import { isUUID, sql } from '../../_shared/db.ts'
import { BUCKETS, removeFiles } from '../../_shared/storage.ts'
import { admin } from '../../_shared/supabase.ts'

const RECORD_BUCKETS: Array<{ bucket: string; table: string }> = [
  { bucket: BUCKETS.brandAssets, table: 'brand_assets' },
  { bucket: BUCKETS.socialPosts, table: 'social_posts' },
]

const PAGE = 1000

async function listFolder(bucket: string, prefix: string): Promise<string[]> {
  const names: string[] = []
  for (let offset = 0; ; offset += PAGE) {
    const { data, error } = await admin.storage.from(bucket).list(prefix, { limit: PAGE, offset })
    if (error) throw error
    names.push(...(data ?? []).map((item) => item.name))
    if (!data || data.length < PAGE) return names
  }
}

export async function removeOrphanedFiles(): Promise<number> {
  let removed = 0
  for (const { bucket, table } of RECORD_BUCKETS) {
    const folders = (await listFolder(bucket, '')).filter(isUUID)
    if (folders.length === 0) continue
    const existing = new Set(
      (await sql<{ id: string }[]>`select id from ${sql(table)} where id in ${sql(folders)}`).map((row) => row.id),
    )
    for (const folder of folders.filter((id) => !existing.has(id))) {
      const files = await listFolder(bucket, folder)
      await removeFiles(bucket, files.map((name) => `${folder}/${name}`))
      removed += files.length
    }
  }
  return removed
}

export const maintenance = new Hono<AppEnv>({ strict: false })

maintenance.post('/api/internal/cron/storage-cleanup', requireCronSecret, (c) => {
  runInBackground('storage cleanup', async () => {
    const removed = await removeOrphanedFiles()
    if (removed) console.log(`storage cleanup removed ${removed} orphaned files`)
  })
  return c.json({ ok: true }, 202)
})
