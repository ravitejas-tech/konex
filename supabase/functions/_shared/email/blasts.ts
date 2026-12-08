import { pbDate } from '../format.ts'

export const BATCH_SIZE_DEFAULT = 100
export const BATCH_DELAY_DEFAULT = 20

export const BLAST_STATUSES = ['draft', 'sending', 'completed', 'failed'] as const

export interface EmailBlastRow {
  id: string
  name: string
  subject: string
  body_html: string
  body_text: string
  sender_name: string
  sender_email: string
  sender_account: string | null
  batch_size: number
  delay_between_batches: number
  status: string
  total_recipients: number
  total_sent: number
  total_failed: number
  created_by: string
  created: Date | string
  sent_at: string
  error_message: string
}

export interface EmailBlastLeadRow {
  id: string
  name: string
  email: string
  sent: boolean
  failed: boolean
  error_message: string
  sent_at: string
  lead: string | null
}

export const LEAD_VARIABLE_KEYS = [
  'company',
  'phone',
  'title',
  'industry',
  'city',
  'state',
  'country',
  'linkedin_url',
  'website',
  'category',
] as const

export type LeadVariablesRow = Partial<Record<(typeof LEAD_VARIABLE_KEYS)[number] | 'name' | 'email', string>>

export function emailBlastSendValidation(status: string, dryRun: boolean, rerun: boolean, recipientCount: number): string {
  if (status === 'sending') return 'Email blast is already sending.'
  if (status === 'completed' && !dryRun && !rerun) {
    return 'Email blast already completed. Rerun it to send to everyone again, or create a new blast.'
  }
  if (recipientCount === 0) return 'No recipients attached to this email blast.'
  return ''
}

export function emailBlastOutput(row: EmailBlastRow): Record<string, unknown> {
  const out: Record<string, unknown> = {
    id: row.id,
    name: row.name,
    subject: row.subject,
    body_html: row.body_html,
    body_text: row.body_text,
    sender_name: row.sender_name,
    sender_email: row.sender_email,
  }
  if (row.sender_account) out.sender_account_id = row.sender_account
  out.batch_size = Math.trunc(row.batch_size) || BATCH_SIZE_DEFAULT
  out.delay_between_batches = Math.trunc(row.delay_between_batches)
  out.status = row.status
  out.total_recipients = Math.trunc(row.total_recipients)
  out.total_sent = Math.trunc(row.total_sent)
  out.total_failed = Math.trunc(row.total_failed)
  if (row.created_by) out.created_by = row.created_by
  out.created = pbDate(row.created)
  if (row.sent_at) out.sent_at = row.sent_at
  return out
}

export function emailBlastLeadOutput(row: EmailBlastLeadRow): Record<string, unknown> {
  const out: Record<string, unknown> = { id: row.id, name: row.name, email: row.email, sent: row.sent, failed: row.failed }
  if (row.error_message) out.error_message = row.error_message
  if (row.sent_at) out.sent_at = row.sent_at
  return out
}

export function recipientVariables(recipient: { name: string; email: string }, lead: LeadVariablesRow | null): Record<string, string> {
  const variables: Record<string, string> = { name: recipient.name, email: recipient.email }
  for (const key of LEAD_VARIABLE_KEYS) variables[key] = lead?.[key] || ''
  if (lead) {
    if (variables.name === '') variables.name = lead.name ?? ''
    if (variables.email === '') variables.email = lead.email ?? ''
  }
  return variables
}

export function batchEnd(index: number, batchSize: number, total: number): number {
  return Math.min((Math.floor(index / batchSize) + 1) * batchSize, total)
}
