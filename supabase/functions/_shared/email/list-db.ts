import { type Db, isUUID, sql } from '../db.ts'
import type { LeadFilter, ListAddResult } from './lists.ts'

const CHUNK = 1000

export function chunks<T>(values: T[], size = CHUNK): T[][] {
  const out: T[][] = []
  for (let i = 0; i < values.length; i += size) out.push(values.slice(i, i + size))
  return out
}

/** A lead can be in a list and receive its blasts when it has an address and has not unsubscribed. */
export const listableLead = () => sql`trim(l.email) <> '' and l.status <> 'unsubscribed'`

export function likePattern(q: string): string {
  return '%' + q.trim().toLowerCase() + '%'
}

export function leadFilterWhere(filter: LeadFilter) {
  const conditions = [sql`true`]
  for (const column of ['status', 'tag', 'industry', 'country', 'category', 'source'] as const) {
    const value = filter[column].trim()
    if (value !== '') conditions.push(sql`l.${sql(column)} = ${value}`)
  }
  const q = filter.q.trim().toLowerCase()
  if (q !== '') {
    const pattern = '%' + q + '%'
    conditions.push(sql`(
      lower(l."name") like ${pattern} escape '' or lower(l.email) like ${pattern} escape '' or lower(l.company) like ${pattern} escape ''
    )`)
  }
  return conditions.reduce((where, condition) => sql`${where} and ${condition}`)
}

export async function skipLeadOutreachSync(db: Db): Promise<void> {
  await db`select set_config('app.skip_lead_outreach', 'on', true)`
}

export async function listMemberCount(db: Db, listId: string): Promise<number> {
  try {
    const [row] = await db<{ count: number }[]>`select count(*)::int as count from public.lead_list_members where "list" = ${listId}`
    return row.count
  } catch (err) {
    console.warn('Could not count list members', listId, err)
    return 0
  }
}

export async function addLeadIDsToList(db: Db, listId: string, leadIds: string[]): Promise<ListAddResult> {
  const unique = [...new Set(leadIds.filter((id) => id !== ''))]
  let eligible = 0
  let added = 0
  for (const chunk of chunks(unique.filter(isUUID))) {
    const [count] = await db<{ n: number }[]>`
      select count(*)::int as n from public.leads l where l.id in ${db(chunk)} and ${listableLead()}
    `
    eligible += count.n
    const inserted = await db`
      insert into public.lead_list_members ("list", lead)
      select ${listId}, l.id from public.leads l where l.id in ${db(chunk)} and ${listableLead()}
      on conflict ("list", lead) do nothing
    `
    added += inserted.count
  }
  return { added, already_in_list: eligible - added, excluded: unique.length - eligible }
}
