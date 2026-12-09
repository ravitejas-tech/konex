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
export type Tx = postgres.ReservedSql
export type Db = Sql | Tx

export async function transaction<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
  const tx = await sql.reserve()
  try {
    await tx`begin`
    let result: T
    try {
      result = await fn(tx)
    } catch (err) {
      await tx`rollback`.catch(() => {})
      throw err
    }
    await tx`commit`
    return result
  } finally {
    tx.release()
  }
}

export function isUniqueViolation(err: unknown): boolean {
  return (err as { code?: string })?.code === '23505'
}

export const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function isUUID(value: unknown): value is string {
  return typeof value === 'string' && UUID_PATTERN.test(value)
}
