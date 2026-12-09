import { isUUID } from '../db.ts'
import { type Body, fields } from './bind.ts'

export interface ContactRow {
  id: string
  name: string
  email: string
}

export type RecipientSelection = { all: true; search: string } | { all: false; ids: string[] }

const CHUNK = 1000

export function chunks<T>(values: T[], size = CHUNK): T[][] {
  const out: T[][] = []
  for (let i = 0; i < values.length; i += size) out.push(values.slice(i, i + size))
  return out
}

export function parseRecipientSelection(body: Body, message: string): RecipientSelection | string {
  const input = fields(body, message)
  if (input.bool('all') === true) return { all: true, search: (input.optionalString('search') ?? '').trim() }
  if (body.lead_ids === undefined || body.lead_ids === null) return 'Choose contacts with lead_ids, or set all to true.'
  const ids = input.strings('lead_ids')
  if (!ids.every(isUUID)) return 'lead_ids must contain contact ids.'
  return { all: false, ids: [...new Set(ids.map((id) => id.toLowerCase()))] }
}

export function containsPattern(search: string): string {
  return '%' + search.replace(/[\\%_]/g, (ch) => '\\' + ch) + '%'
}

export function orderByIds<T extends { id: string }>(rows: T[], ids: string[]): T[] {
  const position = new Map(ids.map((id, index) => [id.toLowerCase(), index]))
  return [...rows].sort((a, b) => (position.get(a.id.toLowerCase()) ?? Infinity) - (position.get(b.id.toLowerCase()) ?? Infinity))
}

export function dedupeByEmail<T extends { email: string }>(rows: T[]): T[] {
  const seen = new Set<string>()
  const out: T[] = []
  for (const row of rows) {
    const key = row.email.trim().toLowerCase()
    if (key === '' || seen.has(key)) continue
    seen.add(key)
    out.push(row)
  }
  return out
}
