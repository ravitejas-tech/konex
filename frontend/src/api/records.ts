import type { PostgrestError } from '@supabase/supabase-js'
import { supabase } from '../lib/supabase'

export interface RecordPage<T> {
  items: T[]
  page: number
  perPage: number
  totalItems: number
  totalPages: number
}

type Row = Record<string, unknown>

const selectRows = (table: string, columns: string, options?: { count?: 'exact'; head?: boolean }) =>
  supabase.from(table).select<string, Row>(columns, options)

type SelectQuery = ReturnType<typeof selectRows>
export type QueryFilter = (query: SelectQuery) => SelectQuery

export interface ListOptions {
  select?: string
  sort?: string
  filter?: QueryFilter
}

const NULLABLE_COLUMNS: Record<string, string[]> = {
  ai_skills: ['published_at'],
  analytics_connections: ['token_expires_at', 'last_synced_at'],
  analytics_posts: ['insights_synced_at', 'synced_at'],
  brand_knowledge: ['campaign', 'email_template'],
  calendar_entries: ['campaign'],
  deal_activities: ['deal'],
  deal_tasks: ['deal'],
  deals: ['lead'],
  email_blast_leads: ['campaign', 'lead'],
  email_blasts: ['sender_account'],
  lead_list_members: ['list', 'lead'],
  lead_messages: ['sent_at'],
  lead_vpi_answers: ['lead', 'question', 'option'],
  lead_vpi_scores: ['lead'],
  proposal_activities: ['proposal'],
  proposal_versions: ['proposal'],
  proposals: ['lead', 'deal', 'sender_account', 'template'],
  social_posts: ['campaign', 'scheduled_at', 'approved_at', 'published_at'],
  visual_generations: ['post'],
  vpi_options: ['question'],
  vpi_questions: ['category'],
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const MAX_ROWS = 1000

export class RecordError extends Error {
  readonly isAxiosError = true
  readonly response: { status: number; data: { status: number; message: string; data: Record<string, unknown> } }

  constructor(status: number, message: string, data: Record<string, unknown> = {}) {
    super(message)
    this.response = { status, data: { status, message, data } }
  }
}

function recordError(error: PostgrestError, status: number, action: string): RecordError {
  switch (error.code) {
    case '23505': {
      const field = /Key \(([^)]+)\)=/.exec(error.details ?? '')?.[1]?.replace(/^lower\(|\)$/g, '')
      const data = field ? { [field]: { code: 'validation_not_unique', message: 'Value must be unique.' } } : {}
      return new RecordError(400, `Failed to ${action} record.`, data)
    }
    case '23502':
    case '23514':
    case '22P02':
    case '22007':
      return new RecordError(400, `Failed to ${action} record.`, { detail: error.message })
    case '23503':
      return new RecordError(
        400,
        action === 'delete' ? 'Failed to delete record. Make sure that the record is not part of a required relation reference.' : `Failed to ${action} record.`,
      )
    case '42501':
      return new RecordError(403, 'The authorized record is not allowed to perform this action.')
    case 'PGRST116':
      return new RecordError(404, "The requested resource wasn't found.")
    default:
      return new RecordError(status >= 400 ? status : 400, error.message || `Failed to ${action} record.`)
  }
}

function normalizeBody(table: string, body: Record<string, unknown>): Record<string, unknown> {
  const nullable = NULLABLE_COLUMNS[table] ?? []
  const out: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(body)) {
    if (value === undefined) continue
    out[key] = value === '' && nullable.includes(key) ? null : value
  }
  return out
}

function applySort(query: SelectQuery, sort?: string): SelectQuery {
  if (!sort) return query
  let sorted = query
  for (const raw of sort.split(',')) {
    const field = raw.trim()
    if (!field) continue
    const descending = field.startsWith('-')
    const column = field.replace(/^[-+]/, '')
    sorted = sorted.order(column, { ascending: !descending })
  }
  return sorted
}

export async function listRecordPage<T>(
  table: string,
  { page = 1, perPage = 30, select = '*', sort, filter }: ListOptions & { page?: number; perPage?: number },
): Promise<RecordPage<T>> {
  const from = (Math.max(page, 1) - 1) * perPage
  let query = selectRows(table, select, { count: 'exact' })
  if (filter) query = filter(query)
  query = applySort(query, sort)
  const { data, error, count, status } = await query.range(from, from + perPage - 1)
  if (error) throw recordError(error, status, 'list')
  const totalItems = count ?? 0
  return {
    items: (data ?? []) as T[],
    page,
    perPage,
    totalItems,
    totalPages: Math.max(1, Math.ceil(totalItems / perPage)),
  }
}

export async function countRecords(table: string, filter?: QueryFilter): Promise<number> {
  let query = selectRows(table, 'id', { count: 'exact', head: true })
  if (filter) query = filter(query)
  const { error, count, status } = await query
  if (error) throw recordError(error, status, 'list')
  return count ?? 0
}

export async function listRecords<T>(table: string, { select = '*', sort, filter }: ListOptions = {}): Promise<T[]> {
  const items: T[] = []
  for (let from = 0; ; from += MAX_ROWS) {
    let query = selectRows(table, select)
    if (filter) query = filter(query)
    query = applySort(query, sort ?? 'id')
    const { data, error, status } = await query.range(from, from + MAX_ROWS - 1)
    if (error) throw recordError(error, status, 'list')
    items.push(...((data ?? []) as T[]))
    if (!data || data.length < MAX_ROWS) return items
  }
}

export async function getRecord<T>(table: string, id: string | number, select = '*'): Promise<T> {
  const key = String(id)
  if (!UUID.test(key)) throw new RecordError(404, "The requested resource wasn't found.")
  const { data, error, status } = await supabase.from(table).select(select).eq('id', key).single()
  if (error) throw recordError(error, status, 'view')
  return data as T
}

export async function createRecord<T>(table: string, body: Record<string, unknown>, select = '*'): Promise<T> {
  const { data, error, status } = await supabase.from(table).insert(normalizeBody(table, body)).select(select).single()
  if (error) throw recordError(error, status, 'create')
  return data as T
}

export async function updateRecord<T>(
  table: string,
  id: string | number,
  body: Record<string, unknown>,
  select = '*',
): Promise<T> {
  const key = String(id)
  if (!UUID.test(key)) throw new RecordError(404, "The requested resource wasn't found.")
  const { data, error, status } = await supabase
    .from(table)
    .update(normalizeBody(table, body))
    .eq('id', key)
    .select(select)
    .single()
  if (error) throw recordError(error, status, 'update')
  return data as T
}

export async function deleteRecord(table: string, id: string | number): Promise<void> {
  const key = String(id)
  if (!UUID.test(key)) throw new RecordError(404, "The requested resource wasn't found.")
  const { data, error, status } = await supabase.from(table).delete().eq('id', key).select('id')
  if (error) throw recordError(error, status, 'delete')
  if (!data || data.length === 0) throw new RecordError(404, "The requested resource wasn't found.")
}

export function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (ch) => `\\${ch}`)
}

export function orFilterValue(value: string): string {
  return `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`
}
