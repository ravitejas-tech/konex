import Papa from 'papaparse'
import { countRecords, createRecord, deleteRecord, escapeLike, listRecordPage, listRecords, orFilterValue, updateRecord } from './records'
import type { QueryFilter, RecordPage } from './records'
import type { Lead, LeadFilterOptions, LeadStatus } from '../types'

export type PocketBaseLead = Omit<Lead, 'id'> & { id: string; tag?: string }

export interface PocketBaseLeadList extends Omit<RecordPage<PocketBaseLead>, 'totalItems' | 'totalPages'> {
  total: number
  pages: number
}

// Pseudo status for the default view: leads still being worked (not converted or unsubscribed).
export const OPEN_LEADS = 'OPEN'
// Pseudo tag matching every tag that auto-qualifies a lead for an outreach deal.
export const HIGH_INTENT_TAGS = 'HIGH_INTENT'
const HIGH_INTENT_TAG_VALUES = ['Hot', 'Warm', 'High Priority']
const openLeads: QueryFilter = (q) => q.neq('status', 'converted').neq('status', 'unsubscribed')
const highIntent: QueryFilter = (q) => q.in('tag', HIGH_INTENT_TAG_VALUES)

export interface LeadQuery {
  page: number
  perPage: number
  search?: string
  status?: LeadStatus | typeof OPEN_LEADS
  tag?: string
  industry?: string
  country?: string
  category?: string
}

interface CsvLead {
  name: string
  email: string
  company?: string
  phone?: string
  title?: string
  industry?: string
  city?: string
  state?: string
  country?: string
  linkedin_url?: string
  website?: string
  source?: string
  category?: string
}

interface CsvRow extends Record<string, string | undefined> {}

export interface LeadCsvImportResult {
  imported: number
  updated: number
  skipped: number
  errors: number
  total: number
}

export async function listLeads(query: LeadQuery): Promise<PocketBaseLeadList> {
  const filter: QueryFilter = (q) => {
    if (query.search) {
      const pattern = orFilterValue(`%${escapeLike(query.search)}%`)
      q = q.or(`name.ilike.${pattern},email.ilike.${pattern}`)
    }
    if (query.status === OPEN_LEADS) q = openLeads(q)
    else if (query.status) q = q.eq('status', query.status)
    if (query.tag === HIGH_INTENT_TAGS) q = highIntent(q)
    else if (query.tag) q = q.eq('tag', query.tag)
    if (query.industry) q = q.eq('industry', query.industry)
    if (query.country) q = q.eq('country', query.country)
    if (query.category) q = q.eq('category', query.category)
    return q
  }

  const data = await listRecordPage<PocketBaseLead>('leads', {
    page: query.page,
    perPage: query.perPage,
    // Open leads: oldest first so stale ones surface; otherwise newest first.
    sort: query.status === OPEN_LEADS ? 'created' : '-created',
    filter,
  })

  return {
    ...data,
    total: data.totalItems,
    pages: data.totalPages,
  }
}

export async function getLeadFilterOptions(): Promise<LeadFilterOptions> {
  const values: Pick<LeadFilterOptions, 'industries' | 'countries' | 'categories' | 'sources'> = {
    industries: [],
    countries: [],
    categories: [],
    sources: [],
  }
  const fields = ['industry', 'country', 'category', 'source'] as const
  const seen = Object.fromEntries(fields.map(field => [field, new Set<string>()])) as Record<
    typeof fields[number],
    Set<string>
  >

  const records = await listRecords<Pick<PocketBaseLead, typeof fields[number]>>('leads', { select: fields.join(',') })
  for (const record of records) {
    for (const field of fields) {
      const value = record[field]?.trim()
      if (value) seen[field].add(value)
    }
  }

  values.industries = [...seen.industry].sort()
  values.countries = [...seen.country].sort()
  values.categories = [...seen.category].sort()
  values.sources = [...seen.source].sort()
  return values
}

export async function createLead(body: Record<string, unknown>): Promise<PocketBaseLead> {
  return createRecord<PocketBaseLead>('leads', body)
}

export async function updateLead(id: string, body: Record<string, unknown>): Promise<PocketBaseLead> {
  return updateRecord<PocketBaseLead>('leads', id, body)
}

export async function deleteLead(id: string): Promise<void> {
  await deleteRecord('leads', id)
}

async function getExistingLeads(): Promise<Map<string, Pick<PocketBaseLead, 'id' | 'email'>>> {
  const existing = new Map<string, Pick<PocketBaseLead, 'id' | 'email'>>()
  const records = await listRecords<Pick<PocketBaseLead, 'id' | 'email'>>('leads', { select: 'id,email' })
  for (const record of records) existing.set(record.email.toLowerCase(), record)
  return existing
}

function csvColumn(row: CsvRow, ...keys: string[]): string | undefined {
  for (const key of keys) {
    const value = row[key]?.trim().replace(/^'/, '')
    if (value) return value
  }
  return undefined
}

function mapCsvLead(row: CsvRow): CsvLead {
  const fullName = csvColumn(row, 'name')
    ?? [csvColumn(row, 'first name', 'firstname'), csvColumn(row, 'last name', 'lastname')]
      .filter(Boolean)
      .join(' ')
  return {
    name: fullName,
    email: (csvColumn(row, 'email') ?? '').toLowerCase(),
    company: csvColumn(row, 'company', 'company name', 'company_name'),
    phone: csvColumn(row, 'phone', 'mobile phone', 'work direct phone', 'mobile', 'corporate phone', 'phone number'),
    title: csvColumn(row, 'title', 'job title', 'designation'),
    industry: csvColumn(row, 'industry'),
    city: csvColumn(row, 'city'),
    state: csvColumn(row, 'state'),
    country: csvColumn(row, 'country'),
    linkedin_url: csvColumn(row, 'person linkedin url', 'linkedin url', 'linkedin_url', 'linkedin'),
    website: csvColumn(row, 'website', 'domain'),
    source: csvColumn(row, 'source', 'lists'),
    category: csvColumn(row, 'category'),
  }
}

export async function importLeadsFromCsv(file: File): Promise<LeadCsvImportResult> {
  const parsed = await new Promise<Papa.ParseResult<CsvRow>>((resolve, reject) => {
    Papa.parse<CsvRow>(file, {
      header: true,
      skipEmptyLines: 'greedy',
      transformHeader: header => header.replace(/^\uFEFF/, '').trim().toLowerCase(),
      complete: resolve,
      error: reject,
    })
  })
  const parseError = parsed.errors[0]
  if (parseError) {
    const row = parseError.row === undefined ? 'an unknown row' : `row ${parseError.row + 1}`
    throw new Error(`CSV parsing failed on ${row}: ${parseError.message}`)
  }

  const hasEmail = parsed.meta.fields?.includes('email')
  const hasName = parsed.meta.fields?.some(field =>
    ['name', 'first name', 'firstname'].includes(field),
  )
  const rows = parsed.data.map(mapCsvLead)
  const result: LeadCsvImportResult = { imported: 0, updated: 0, skipped: 0, errors: 0, total: rows.length }
  if (!hasEmail || !hasName) {
    return { ...result, errors: 1, total: Math.max(rows.length, 1) }
  }

  const emailPattern = /^[^@\s]+@[^@\s]+\.[^@\s]+$/
  const existing = await getExistingLeads()
  const seen = new Set<string>()
  const writes: Array<{ lead: CsvLead; existingId?: string }> = []

  for (const lead of rows) {
    if (!lead.name || !lead.email || !emailPattern.test(lead.email)) {
      result.errors += 1
    } else if (seen.has(lead.email)) {
      result.skipped += 1
    } else {
      seen.add(lead.email)
      const record = existing.get(lead.email)
      writes.push({
        lead,
        existingId: record?.id,
      })
    }
  }

  const failures: string[] = []
  let nextWrite = 0
  async function writeWorker() {
    while (nextWrite < writes.length) {
      const write = writes[nextWrite++]
      const body = Object.fromEntries(
        Object.entries(write.lead).filter(([, value]) => value !== undefined),
      )
      try {
        if (write.existingId) {
          await updateLead(write.existingId, body)
          result.updated += 1
        } else {
          await createLead({ ...body, status: 'new' })
          result.imported += 1
        }
      } catch (error) {
        failures.push(error instanceof Error ? error.message : String(error))
      }
    }
  }

  await Promise.all(Array.from({ length: Math.min(8, writes.length) }, writeWorker))
  if (failures.length) {
    throw new Error(
      `CSV import partially completed: ${failures.length} record writes failed. ${failures[0]}`,
    )
  }
  return result
}

export interface LeadStats {
  total: number
  open: number
  untouched: number
  highIntentUntouched: number
  inConversation: number
  converted: number
  unsubscribed: number
  addedThisWeek: number
  addedLastWeek: number
}

function countLeads(filter?: QueryFilter): Promise<number> {
  return countRecords('leads', filter)
}

export async function getLeadStats(): Promise<LeadStats> {
  const day = 24 * 60 * 60 * 1000
  const ago = (days: number) => new Date(Date.now() - days * day).toISOString()
  const [total, open, untouched, highIntentUntouched, inConversation, converted, unsubscribed, addedThisWeek, addedTwoWeeks] =
    await Promise.all([
      countLeads(),
      countLeads(openLeads),
      countLeads((q) => q.eq('status', 'new')),
      countLeads((q) => highIntent(q.eq('status', 'new'))),
      countLeads((q) => q.in('status', ['replied', 'interested'])),
      countLeads((q) => q.eq('status', 'converted')),
      countLeads((q) => q.eq('status', 'unsubscribed')),
      countLeads((q) => q.gte('created', ago(7))),
      countLeads((q) => q.gte('created', ago(14))),
    ])
  return {
    total, open, untouched, highIntentUntouched, inConversation, converted, unsubscribed,
    addedThisWeek, addedLastWeek: addedTwoWeeks - addedThisWeek,
  }
}
