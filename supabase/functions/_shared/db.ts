import postgres from 'postgres'
import { env } from './env.ts'

const withoutPipelining = { max_pipeline: 0 }

export const sql = postgres(env('DB_POOLER_URL') || env('SUPABASE_DB_URL'), {
  prepare: false,
  max: 4,
  ...withoutPipelining,
  idle_timeout: 20,
  connect_timeout: 15,
  onnotice: () => {},
})

export type Sql = typeof sql
export type Tx = postgres.TransactionSql
export type Db = Sql | Tx
export type Row = Record<string, unknown>

export function isUniqueViolation(err: unknown): boolean {
  return (err as { code?: string })?.code === '23505'
}

export function isForeignKeyViolation(err: unknown): boolean {
  return (err as { code?: string })?.code === '23503'
}

export function isInvalidUUID(err: unknown): boolean {
  return (err as { code?: string })?.code === '22P02'
}

export const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function isUUID(value: unknown): value is string {
  return typeof value === 'string' && UUID_PATTERN.test(value)
}

export async function findById<T extends Row = Row>(db: Db, table: string, id: string): Promise<T | null> {
  if (!isUUID(id)) return null
  const rows = await db<T[]>`select * from ${db(table)} where id = ${id}`
  return rows[0] ?? null
}
