import { badRequest } from '../http.ts'

export const MAX_ATTACHMENT_BYTES = 15 * 1024 * 1024
export const MAX_MULTIPART_BYTES = 16 * 1024 * 1024

export interface ProposalUpload {
  name: string
  content: Uint8Array
  contentType: string
}

export interface ProposalInput {
  uploads: ProposalUpload[]
  lead_id: string
  deal_id: string
  sender_account_id: string
  template_id: string
  subject: string
  body_html: string
  body_text: string
  cc_emails: string[]
  bcc_emails: string[]
  deadline: string | null
  reminder_date: string | null
  separate_reason: string
  proposal_number: string
  comment: string
  auto_send: boolean | null
  reason: string
  change_note: string
  status: string
  assignee: string
  assigned_accounts_user: string
  invoice_status: string
  project_manager: string
  description: string
}

const ID_FIELDS = ['lead_id', 'deal_id', 'sender_account_id', 'template_id'] as const
const STRING_FIELDS = [
  'subject', 'body_html', 'body_text', 'separate_reason', 'proposal_number', 'comment', 'reason', 'change_note',
  'status', 'assignee', 'assigned_accounts_user', 'invoice_status', 'project_manager', 'description',
] as const
const NULLABLE_STRING_FIELDS = ['deadline', 'reminder_date'] as const
const LIST_FIELDS = ['cc_emails', 'bcc_emails'] as const

export function emptyProposalInput(): ProposalInput {
  return {
    uploads: [], lead_id: '', deal_id: '', sender_account_id: '', template_id: '', subject: '', body_html: '',
    body_text: '', cc_emails: [], bcc_emails: [], deadline: null, reminder_date: null, separate_reason: '',
    proposal_number: '', comment: '', auto_send: null, reason: '', change_note: '', status: '', assignee: '',
    assigned_accounts_user: '', invoice_status: '', project_manager: '', description: '',
  }
}

function idText(value: unknown): string {
  return value === null || value === undefined ? '' : String(value).trim()
}

export function parseProposalInput(raw: unknown, message: string): ProposalInput {
  const input = emptyProposalInput()
  if (raw === null || raw === undefined) return input
  if (typeof raw !== 'object' || Array.isArray(raw)) throw badRequest(message)
  const body = raw as Record<string, unknown>
  for (const field of ID_FIELDS) input[field] = idText(body[field])
  for (const field of STRING_FIELDS) {
    const value = body[field]
    if (value === null || value === undefined) continue
    if (typeof value !== 'string') throw badRequest(message)
    input[field] = value
  }
  for (const field of NULLABLE_STRING_FIELDS) {
    const value = body[field]
    if (value === null || value === undefined) continue
    if (typeof value !== 'string') throw badRequest(message)
    input[field] = value
  }
  for (const field of LIST_FIELDS) {
    const value = body[field]
    if (value === null || value === undefined) continue
    if (!Array.isArray(value)) throw badRequest(message)
    input[field] = value.map((item) => {
      if (item === null) return ''
      if (typeof item !== 'string') throw badRequest(message)
      return item
    })
  }
  const autoSend = body.auto_send
  if (autoSend !== null && autoSend !== undefined) {
    if (typeof autoSend !== 'boolean') throw badRequest(message)
    input.auto_send = autoSend
  }
  return input
}

export function isSafeFilename(name: string): boolean {
  return name !== '' && name !== '.' && name !== '..' && !name.includes('\0') && !/[/\\\r\n]/.test(name)
}

export function storageSafeFilename(name: string): string {
  return name.replace(/[^A-Za-z0-9_ .\-()!@$&=+,;']/g, '_')
}

export async function readProposalForm(form: FormData): Promise<ProposalInput> {
  const uploads: ProposalUpload[] = []
  let total = 0
  for (const [field, value] of form.entries()) {
    if (typeof value === 'string') continue
    if (field !== 'files') throw badRequest('Unexpected proposal file field.')
    if (!isSafeFilename(value.name)) throw badRequest('Invalid attachment filename.')
    total += value.size
    if (total > MAX_ATTACHMENT_BYTES) throw badRequest('Attachments exceed the 15 MB total limit.')
    uploads.push({
      name: storageSafeFilename(value.name),
      content: new Uint8Array(await value.arrayBuffer()),
      contentType: value.type || 'application/octet-stream',
    })
  }
  const payload = form.get('payload')
  let parsed: unknown = {}
  const text = typeof payload === 'string' && payload !== '' ? payload : '{}'
  try {
    parsed = JSON.parse(text)
  } catch {
    throw badRequest('payload must be valid JSON.')
  }
  const input = parseProposalInput(parsed, 'payload must be valid JSON.')
  input.uploads = uploads
  return input
}

export function parseEmailList(raw: string): string[] {
  return raw.split(',').map((item) => item.trim()).filter(Boolean)
}
