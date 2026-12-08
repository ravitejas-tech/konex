import type postgres from 'postgres'
import { type Db, sql } from '../db.ts'
import type { Metrics } from './mapping.ts'
import type { AnalyticsConnection, AnalyticsStore, ConnectionPatch, DatedPost, StoredPost } from './sync.ts'

const asJSON = (value: Metrics) => sql.json(value as postgres.JSONValue)

export const postgresAnalyticsStore: AnalyticsStore = {
  async listConnections() {
    return await sql<AnalyticsConnection[]>`
      select id, platform, account_id, uploads_playlist_id, access_token, refresh_token, token_expires_at
      from public.analytics_connections
      where account_id <> ''
      order by platform
    `
  },

  async updateConnection(id: string, patch: ConnectionPatch) {
    const columns = Object.keys(patch) as (keyof ConnectionPatch)[]
    if (columns.length === 0) return
    await sql`update public.analytics_connections set ${sql(patch, columns)} where id = ${id}`
  },

  async postMetrics(platform: string, externalID: string) {
    const rows = await sql<{ metrics: unknown }[]>`
      select metrics from public.analytics_posts where platform = ${platform} and external_id = ${externalID}
    `
    return rows[0]?.metrics ?? null
  },

  async upsertPost(accountID: string, post: DatedPost, metrics: Metrics, syncedAt: Date) {
    await sql`
      insert into public.analytics_posts
        (platform, external_id, account_id, content_type, title, caption, permalink, thumbnail_url, posted_at, metrics, synced_at)
      values
        (${post.platform}, ${post.externalID}, ${accountID}, ${post.contentType}, ${post.title}, ${post.caption}, ${post.permalink},
         ${post.thumbnailURL}, ${post.postedAt}, ${asJSON(metrics)}, ${syncedAt})
      on conflict (platform, external_id) do update set
        account_id = excluded.account_id,
        content_type = excluded.content_type,
        title = excluded.title,
        caption = excluded.caption,
        permalink = excluded.permalink,
        thumbnail_url = excluded.thumbnail_url,
        posted_at = excluded.posted_at,
        metrics = excluded.metrics,
        synced_at = excluded.synced_at
    `
  },

  async listPosts(platform: string, accountID: string) {
    return await sql<StoredPost[]>`
      select id, external_id, posted_at, metrics, insights_synced_at
      from public.analytics_posts
      where platform = ${platform} and account_id = ${accountID}
      order by insights_synced_at asc nulls first
    `
  },

  async deletePostsExcept(platform: string, accountID: string, keep: string[]) {
    const rows = await sql`
      delete from public.analytics_posts
      where platform = ${platform} and account_id = ${accountID} and not (external_id = any(${keep}::text[]))
      returning id
    `
    return rows.length
  },

  async saveInsights(id: string, metrics: Metrics | null, at: Date) {
    if (metrics === null) {
      await sql`update public.analytics_posts set insights_synced_at = ${at} where id = ${id}`
    } else {
      await sql`update public.analytics_posts set metrics = ${asJSON(metrics)}, insights_synced_at = ${at} where id = ${id}`
    }
  },
}

export async function purgeOtherAccountPosts(db: Db, platform: string, accountID: string): Promise<void> {
  await db`delete from public.analytics_posts where platform = ${platform} and account_id <> ${accountID}`
}

export async function newestWorkingSync(): Promise<{ last_synced_at: Date | null } | undefined> {
  const rows = await sql<{ last_synced_at: Date | null }[]>`
    select last_synced_at from public.analytics_connections
    where account_id <> '' and not reconnect_required
    order by last_synced_at desc nulls last
    limit 1
  `
  return rows[0]
}

export interface ConnectionStatus {
  platform: string
  account_id: string
  account_name: string
  last_synced_at: Date | null
  last_sync_error: string
  reconnect_required: boolean
}

export async function connectionStatuses(): Promise<ConnectionStatus[]> {
  return await sql<ConnectionStatus[]>`
    select platform, account_id, account_name, last_synced_at, last_sync_error, reconnect_required
    from public.analytics_connections
  `
}
