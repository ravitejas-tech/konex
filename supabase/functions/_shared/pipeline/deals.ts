import { pbDate } from '../format.ts'
import { fields, sprint, trimSpace } from './values.ts'

type Row = Record<string, unknown>

export const DEAL_FIELDS = [
  'title', 'company', 'contact_name', 'contact_email', 'contact_phone', 'stage', 'amount', 'currency',
  'mrr', 'win_probability', 'source', 'health', 'priority', 'tags', 'expected_close_date', 'closed_at',
  'loss_reason', 'loss_notes', 'owner', 'created_by', 'created', 'updated', 'industry', 'client_type',
  'competitors', 'deployment_target', 'project_start_date', 'subscription_start_date', 'subscription_end_date',
  'address', 'address2', 'city', 'state', 'postal_code', 'country',
] as const

export const NUMBER_DEAL_FIELDS = new Set(['amount', 'mrr', 'win_probability'])

const CREATE_MANAGED = new Set(['created_by', 'created', 'updated', 'stage', 'owner', 'currency', 'health', 'priority', 'win_probability'])
const UPDATE_LOCKED = new Set(['created_by', 'created', 'updated', 'closed_at', 'loss_reason', 'loss_notes', 'stage'])

export const CREATE_INPUT_FIELDS = DEAL_FIELDS.filter((field) => !CREATE_MANAGED.has(field))
export const UPDATE_INPUT_FIELDS = new Set<string>(DEAL_FIELDS.filter((field) => !UPDATE_LOCKED.has(field)))

export const STAGE_FIELDS = ['name', 'slug', 'sort_order', 'is_system', 'win_probability', 'color']
export const ACTIVITY_FIELDS = ['type', 'actor', 'description', 'old_value', 'new_value', 'created']
export const TASK_FIELDS = ['title', 'due_date', 'is_done', 'assigned_to', 'created_by', 'created']

export function pipelineString(value: unknown): string {
  if (value === null || value === undefined) return ''
  return trimSpace(sprint(value))
}

export function pipelineDate(value: unknown): string | null {
  const text = pipelineString(value)
  return text === '' ? null : text
}

export function defaultPipelineString(value: unknown, fallback: string): string {
  return pipelineString(value) || fallback
}

export function optionalPipelineValue(value: unknown, fallback: unknown): unknown {
  return value === null || value === undefined || pipelineString(value) === '' ? fallback : value
}

export function isDateInputField(field: string): boolean {
  return field.endsWith('_date') || field === 'expected_close_date' || field === 'deployment_target'
}

export function isLostStage(stage: string): boolean {
  return stage === 'lost' || stage === 'closed_lost'
}

export function isWonStage(stage: string): boolean {
  return stage === 'won' || stage === 'closed_won'
}

export function stageSlug(name: string): string {
  return trimSpace(name).toLowerCase().replaceAll(' ', '_')
}

export function statusLabel(status: string): string {
  return fields(status.replaceAll('_', ' '))
    .map((word) => word[0].toUpperCase() + word.slice(1))
    .join(' ')
}

function outputValue(value: unknown): unknown {
  if (value === null || value === undefined || value === '') return null
  if (value instanceof Date) return pbDate(value)
  return value
}

export function outputFields(row: Row, names: readonly string[]): Record<string, unknown> {
  const result: Record<string, unknown> = { id: row.id, record_id: row.id }
  for (const name of names) result[name] = outputValue(row[name])
  return result
}

export interface TaskRow {
  title: string
  due_date: string
  is_done: boolean
}

/** Tasks must already be ordered by due date with undated tasks last. */
export function nextTask<T extends TaskRow>(tasks: T[]): T | null {
  return tasks.find((task) => !task.is_done && task.due_date !== '') ?? tasks.find((task) => task.due_date !== '') ?? null
}

export function dealOutput(deal: Row, next: TaskRow | null, proposal: unknown): Record<string, unknown> {
  const result = outputFields(deal, DEAL_FIELDS)
  result.currency = (deal.currency as string) || 'INR'
  result.owner = deal.owner ?? ''
  result.created_by = deal.created_by ?? ''
  result.lead_id = deal.lead ?? null
  result.next_task_title = next ? next.title : null
  result.next_task_due = next ? next.due_date : null
  result.proposal = proposal
  return result
}

function parseStrings(raw: string): { ok: true; value: string[] | null } | { ok: false } {
  try {
    const parsed = JSON.parse(raw)
    if (parsed === null) return { ok: true, value: null }
    if (Array.isArray(parsed) && parsed.every((item) => typeof item === 'string')) return { ok: true, value: parsed }
  } catch {
    // not a JSON string array
  }
  return { ok: false }
}

export function savedAttachments(proposalValue: string, latestVersionNames: string | null): string[] | null {
  let saved: string[] | null = []
  if (proposalValue !== '') {
    const parsed = parseStrings(proposalValue)
    saved = parsed.ok ? parsed.value : proposalValue.split(',').map((item) => trimSpace(item)).filter((item) => item !== '')
  }
  if ((saved?.length ?? 0) === 0 && latestVersionNames !== null) {
    const parsed = parseStrings(latestVersionNames)
    if (parsed.ok) saved = parsed.value
  }
  return saved
}

function asObject(value: unknown): Row | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Row) : null
}

export function proposalSummary(proposal: Row, versionCount: number, latestVersionNames: string | null): Record<string, unknown> {
  const status = String(proposal.status ?? '')
  const summary: Record<string, unknown> = {
    id: proposal.id,
    proposal_number: proposal.proposal_number ?? '',
    proposal_type: proposal.proposal_type ?? '',
    status,
    sent_at: proposal.sent_at ?? '',
    version_count: versionCount,
    current_version: proposal.current_version ?? 0,
    status_label: statusLabel(status),
    saved_attachments: savedAttachments(String(proposal.saved_attachments ?? ''), latestVersionNames),
  }
  const data = String(proposal.pdf_data_json ?? '')
  if (data !== '') {
    let document: Row | null = null
    try {
      document = asObject(JSON.parse(data))
    } catch {
      document = null
    }
    const commercial = asObject(document?.commercial_and_timeline)
    if (commercial) {
      const oneTime = asObject(commercial.one_time_pricing)
      if (oneTime) summary.one_time_total = oneTime.total_payable ?? null
      const monthly = asObject(commercial.monthly_pricing)
      if (monthly) summary.subscription_total = monthly.total_payable ?? null
    }
  }
  return summary
}

const PLACEHOLDER_NAMES = new Set(['company name', 'mr. contact person', 'contact person', 'client name'])

export interface LeadMatchNeedle {
  kind: 'email' | 'name' | 'company'
  value: string
}

export function leadMatchNeedles(query: { email?: string; name?: string; company?: string }): LeadMatchNeedle[] {
  const needles: LeadMatchNeedle[] = [
    { kind: 'email', value: trimSpace(query.email ?? '').toLowerCase() },
    { kind: 'name', value: fields(query.name ?? '').join(' ').toLowerCase() },
    { kind: 'company', value: fields(query.company ?? '').join(' ').toLowerCase() },
  ]
  return needles.filter((needle) => new TextEncoder().encode(needle.value).length >= 3 && !PLACEHOLDER_NAMES.has(needle.value))
}
