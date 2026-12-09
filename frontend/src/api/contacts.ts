import Papa from 'papaparse'
import { UserError } from '../lib/apiMessage'
import { PAGE_SIZE } from '../lib/paging'
import type { Contact } from '../types'
import {
  countRecords,
  createRecord,
  createRecords,
  deleteRecord,
  escapeLike,
  getRecord,
  listRecordPage,
  listRecords,
  orFilterValue,
  updateRecord,
} from './records'
import type { QueryFilter, RecordPage } from './records'

export type ContactInput = Pick<Contact, 'name' | 'email' | 'phone' | 'company'>

export const EMAIL_PATTERN = /^[^@\s]+@[^@\s]+\.[^@\s]+$/

export function contactSearchFilter(search: string): QueryFilter | undefined {
  const term = search.trim()
  if (!term) return undefined
  const like = orFilterValue(`%${escapeLike(term)}%`)
  return (q) => q.or(`name.ilike.${like},email.ilike.${like},company.ilike.${like}`)
}

export function listContacts({ page, search = '' }: { page: number; search?: string }): Promise<RecordPage<Contact>> {
  return listRecordPage<Contact>('leads', {
    page,
    perPage: PAGE_SIZE,
    sort: '-created',
    filter: contactSearchFilter(search),
  })
}

export async function listContactIds(search = ''): Promise<string[]> {
  const rows = await listRecords<{ id: string }>('leads', { select: 'id', filter: contactSearchFilter(search) })
  return rows.map((row) => row.id)
}

export function countContacts(search = ''): Promise<number> {
  return countRecords('leads', contactSearchFilter(search))
}

export function getContact(id: string): Promise<Contact> {
  return getRecord<Contact>('leads', id)
}

function cleanInput(input: ContactInput): ContactInput {
  return {
    name: input.name.trim(),
    email: input.email.trim().toLowerCase(),
    phone: input.phone.trim(),
    company: input.company.trim(),
  }
}

export function createContact(input: ContactInput): Promise<Contact> {
  return createRecord<Contact>('leads', { ...cleanInput(input) })
}

export function updateContact(id: string, input: ContactInput): Promise<Contact> {
  return updateRecord<Contact>('leads', id, { ...cleanInput(input) })
}

export function deleteContact(id: string): Promise<void> {
  return deleteRecord('leads', id)
}

type CsvRow = Record<string, string | undefined>

export interface CsvSkippedRow {
  row: number
  reason: string
}

export interface CsvImportPlan {
  fileName: string
  rowsChecked: number
  columns: string[]
  missingColumns: string[]
  creates: ContactInput[]
  updates: Array<{ id: string; input: ContactInput }>
  skipped: CsvSkippedRow[]
}

export interface CsvImportResult {
  created: number
  updated: number
  failed: number
}

const CSV_COLUMNS = {
  name: ['name', 'full name', 'contact name'],
  firstName: ['first name', 'firstname', 'first_name'],
  lastName: ['last name', 'lastname', 'last_name'],
  email: ['email', 'email address', 'e-mail'],
  phone: ['phone', 'phone number', 'mobile', 'mobile phone', 'work direct phone', 'corporate phone'],
  company: ['company', 'company name', 'company_name', 'organization', 'organisation'],
}

function column(row: CsvRow, keys: string[]): string {
  for (const key of keys) {
    const value = row[key]?.trim().replace(/^'/, '')
    if (value) return value
  }
  return ''
}

function mapRow(row: CsvRow): ContactInput {
  const name = column(row, CSV_COLUMNS.name)
    || [column(row, CSV_COLUMNS.firstName), column(row, CSV_COLUMNS.lastName)].filter(Boolean).join(' ')
  return {
    name,
    email: column(row, CSV_COLUMNS.email).toLowerCase(),
    phone: column(row, CSV_COLUMNS.phone),
    company: column(row, CSV_COLUMNS.company),
  }
}

export async function planCsvImport(file: File): Promise<CsvImportPlan> {
  const parsed = await new Promise<Papa.ParseResult<CsvRow>>((resolve, reject) => {
    Papa.parse<CsvRow>(file, {
      header: true,
      skipEmptyLines: 'greedy',
      transformHeader: (header) => header.replace(/^﻿/, '').trim().toLowerCase(),
      complete: resolve,
      error: reject,
    })
  })
  const parseError = parsed.errors.find((error) => error.type !== 'FieldMismatch')
  if (parseError) {
    const where = parseError.row === undefined ? '' : ` on row ${parseError.row + 2}`
    throw new UserError(`This file couldn't be read${where}: ${parseError.message}`)
  }

  const fields = parsed.meta.fields ?? []
  const has = (keys: string[]) => keys.some((key) => fields.includes(key))
  const columns = (['name', 'email', 'phone', 'company'] as const).filter((key) =>
    key === 'name' ? has(CSV_COLUMNS.name) || has(CSV_COLUMNS.firstName) : has(CSV_COLUMNS[key]),
  )
  const missingColumns = (['name', 'email'] as const).filter((key) => !columns.includes(key))
  const plan: CsvImportPlan = {
    fileName: file.name,
    rowsChecked: parsed.data.length,
    columns,
    missingColumns,
    creates: [],
    updates: [],
    skipped: [],
  }
  if (missingColumns.length) return plan

  const existing = new Map<string, string>()
  for (const record of await listRecords<{ id: string; email: string }>('leads', { select: 'id,email' })) {
    existing.set(record.email.toLowerCase(), record.id)
  }

  const firstRowFor = new Map<string, number>()
  parsed.data.forEach((raw, index) => {
    const row = index + 2
    const input = mapRow(raw)
    if (!input.email) return plan.skipped.push({ row, reason: 'No email address' })
    if (!EMAIL_PATTERN.test(input.email)) return plan.skipped.push({ row, reason: `"${input.email}" isn't a valid email` })
    if (!input.name) return plan.skipped.push({ row, reason: 'No name' })
    const earlier = firstRowFor.get(input.email)
    if (earlier) return plan.skipped.push({ row, reason: `Same email as row ${earlier}` })
    firstRowFor.set(input.email, row)
    const id = existing.get(input.email)
    if (id) plan.updates.push({ id, input })
    else plan.creates.push(input)
  })
  return plan
}

const IMPORT_CHUNK = 200

export async function runCsvImport(plan: CsvImportPlan): Promise<CsvImportResult> {
  const result: CsvImportResult = { created: 0, updated: 0, failed: 0 }
  const writes: Array<() => Promise<void>> = []

  for (let start = 0; start < plan.creates.length; start += IMPORT_CHUNK) {
    const chunk = plan.creates.slice(start, start + IMPORT_CHUNK).map(cleanInput)
    writes.push(async () => {
      try {
        result.created += await createRecords('leads', chunk)
      } catch {
        for (const input of chunk) {
          try {
            await createRecord('leads', { ...input }, 'id')
            result.created += 1
          } catch {
            result.failed += 1
          }
        }
      }
    })
  }

  for (const { id, input } of plan.updates) {
    writes.push(async () => {
      const body: Partial<ContactInput> = { name: input.name.trim() }
      if (input.phone.trim()) body.phone = input.phone.trim()
      if (input.company.trim()) body.company = input.company.trim()
      try {
        await updateRecord('leads', id, body, 'id')
        result.updated += 1
      } catch {
        result.failed += 1
      }
    })
  }

  let next = 0
  async function worker() {
    while (next < writes.length) await writes[next++]()
  }
  await Promise.all(Array.from({ length: Math.min(6, writes.length) }, worker))
  return result
}
