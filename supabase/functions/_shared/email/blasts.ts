import { pbDate } from '../format.ts'
import { badRequest } from '../http.ts'
import { type AttachmentRef, parseAttachmentRefs, storedAttachments } from './attachments.ts'
import { type Body, fields } from './bind.ts'

export const BATCH_SIZE_DEFAULT = 100
export const BATCH_DELAY_DEFAULT = 20

export const BLAST_STATUSES = ['draft', 'sending', 'paused', 'completed', 'failed'] as const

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
  status_changed_at: Date | string | null
  attachments?: unknown
}

export interface EmailBlastLeadRow {
  id: string
  name: string
  email: string
  sent: boolean
  failed: boolean
  error_message: string
  sent_at: string
  failed_at: Date | string | null
  lead: string | null
}

export interface ContactVariables {
  name: string
  email: string
  phone: string
  company: string
}

export interface CampaignFields {
  name?: string
  subject?: string
  body_html?: string
  body_text?: string
  sender_account_id?: string
  batch_size?: number
  delay_between_batches?: number
  attachments?: AttachmentRef[]
}

const REQUIRED_FIELDS = 'Name, subject, body, and sender account are required.'

export function campaignFields(body: Body, creating: boolean): CampaignFields {
  const input = fields(body, creating ? 'Invalid campaign.' : 'Invalid campaign update.')
  const out: CampaignFields = {}
  for (const key of ['name', 'subject', 'sender_account_id'] as const) {
    const value = input.optionalString(key)
    if (value !== null) out[key] = value.trim()
  }
  const bodyHTML = input.optionalString('body_html')
  if (bodyHTML !== null) out.body_html = bodyHTML
  const bodyText = input.optionalString('body_text')
  if (bodyText !== null) out.body_text = bodyText
  for (const key of ['name', 'subject', 'body_html', 'sender_account_id'] as const) {
    if (creating ? !out[key] : out[key] === '') throw badRequest(REQUIRED_FIELDS)
  }

  const batchSize = input.int('batch_size')
  if (batchSize !== null) {
    if (batchSize < 1 || batchSize > 1000) throw badRequest('Batch size must be between 1 and 1000.')
    out.batch_size = batchSize
  }
  const delay = input.int('delay_between_batches')
  if (delay !== null) {
    if (delay < 0 || delay > 86400) throw badRequest('Batch delay must be between 0 and 86400 seconds.')
    out.delay_between_batches = delay
  }
  const attachments = parseAttachmentRefs(body.attachments, creating ? 'Invalid campaign.' : 'Invalid campaign update.')
  if (attachments !== undefined) out.attachments = attachments
  if (creating) {
    out.body_text ??= ''
    out.batch_size ??= BATCH_SIZE_DEFAULT
    out.delay_between_batches ??= BATCH_DELAY_DEFAULT
  }
  return out
}

export function emailBlastSendValidation(
  status: string,
  dryRun: boolean,
  rerun: boolean,
  recipientCount: number,
  failedCount: number,
): string {
  if (status === 'sending') return 'Campaign is already sending.'
  if (status === 'paused') return 'Campaign is paused. Resume it to continue sending.'
  if (rerun && !dryRun) {
    return (status === 'completed' || status === 'failed') && failedCount > 0 ? '' : 'Nothing to retry.'
  }
  if (status === 'completed' && !dryRun) return 'Campaign already completed. Retry its failed recipients or create a new campaign.'
  if (recipientCount === 0) return 'No recipients attached to this campaign.'
  return ''
}

export function pauseValidation(status: string): string {
  return status === 'sending' ? '' : 'Only a campaign that is sending can be paused.'
}

export function resumeValidation(status: string): string {
  return status === 'paused' ? '' : 'Only a paused campaign can be resumed.'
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
  if (row.error_message) out.error_message = row.error_message
  if (row.status_changed_at) out.status_changed_at = pbDate(row.status_changed_at)
  out.attachments = storedAttachments(row.attachments)
  return out
}

export function emailBlastLeadOutput(row: EmailBlastLeadRow): Record<string, unknown> {
  const out: Record<string, unknown> = { id: row.id, name: row.name, email: row.email, sent: row.sent, failed: row.failed }
  if (row.lead) out.lead_id = row.lead
  if (row.error_message) out.error_message = row.error_message
  if (row.sent_at) out.sent_at = row.sent_at
  if (row.failed_at) out.failed_at = pbDate(row.failed_at)
  return out
}

export function recipientVariables(
  recipient: { name: string; email: string },
  lead: Partial<ContactVariables> | null,
): Record<string, string> {
  return {
    name: recipient.name || lead?.name || '',
    email: recipient.email || lead?.email || '',
    phone: lead?.phone || '',
    company: lead?.company || '',
  }
}

export function batchEnd(index: number, batchSize: number, total: number): number {
  return Math.min((Math.floor(index / batchSize) + 1) * batchSize, total)
}
