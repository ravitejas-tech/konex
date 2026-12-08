import type { Db, Row } from '../db.ts'
import { isUUID } from '../db.ts'
import { pbDate } from '../format.ts'
import { badRequest, notFound } from '../http.ts'

export interface ProposalRow {
  id: string
  lead_name: string
  lead_email: string
  sender_name: string
  sender_email: string
  cc_emails: string
  bcc_emails: string
  subject: string
  body_html: string
  body_text: string
  approver_username: string
  approved_at: string
  rejection_reason: string
  gmail_thread_id: string
  gmail_message_id_header: string
  deadline: string
  reminder_date: string
  reminder_sent: boolean
  status: string
  assigned_accounts_user: string
  invoice_status: string
  project_manager: string
  project_status: string
  proposal_type: string
  current_version: number
  proposal_number: string
  folder_slug: string
  created_by: string
  sent_at: string
  lead: string | null
  deal: string | null
  sender_account: string | null
  template: string | null
  storage_path: string
  created: Date
  updated: Date
}

export interface VersionRow {
  id: string
  version_number: number
  subject: string
  body_html: string
  change_note: string
  attachment_names: string
  gmail_message_id: string
  previous_status: string
  approver_username: string
  approved_at: string
  created_by: string
  sent_by: string
  sent_at: string
  proposal: string | null
  created: Date
}

export const LOOKUP_ERROR = 'Proposal or related record not found.'

export function fieldsOut(row: object, fields: string): Row {
  const source = row as Row
  const out: Row = { id: source.id, record_id: source.id }
  for (const field of fields.split(/\s+/).filter(Boolean)) {
    const value = source[field]
    out[field] = value === '' || value === undefined ? null : value instanceof Date ? pbDate(value) : value
  }
  return out
}

export async function findProposal(db: Db, id: string, lock = false): Promise<ProposalRow> {
  if (!isUUID(id)) throw notFound(LOOKUP_ERROR)
  const rows = lock
    ? await db<ProposalRow[]>`select * from public.proposals where id = ${id} for update`
    : await db<ProposalRow[]>`select * from public.proposals where id = ${id}`
  if (!rows[0]) throw notFound(LOOKUP_ERROR)
  return rows[0]
}

export async function findRecord<T extends object = Row>(db: Db, table: string, id: string): Promise<T> {
  if (!isUUID(id)) throw notFound(LOOKUP_ERROR)
  const rows = await db<T[]>`select * from ${db(table)} where id = ${id}`
  if (!rows[0]) throw notFound(LOOKUP_ERROR)
  return rows[0]
}

export async function findVersion(db: Db, proposalId: string, number: number): Promise<VersionRow | null> {
  const rows = await db<VersionRow[]>`
    select * from public.proposal_versions where proposal = ${proposalId} and version_number = ${number}
  `
  return rows[0] ?? null
}

export async function isProposalSent(db: Db, p: ProposalRow): Promise<boolean> {
  if (p.proposal_type === 'manually_added') return p.sent_at !== ''
  const v = await findVersion(db, p.id, p.current_version)
  return v !== null && v.sent_at !== ''
}

export async function logActivity(
  db: Db,
  proposalId: string,
  actor: string,
  type: string,
  description: string,
  oldValue = '',
  newValue = '',
): Promise<void> {
  await db`
    insert into public.proposal_activities ${db({
      proposal: proposalId, actor, type, description, old_value: oldValue, new_value: newValue,
    })}
  `
}

export async function notify(db: Db, proposalId: string, username: string, title: string, message: string): Promise<void> {
  await db`
    insert into public.notifications ${db({ user: username, title, message, link: `/proposals/${proposalId}` })}
  `
}

export async function notifyApprovers(db: Db, p: ProposalRow): Promise<void> {
  const approvers = await db<{ username: string }[]>`
    select u.username from public.users u join public.roles r on r.id = u.role
    where u.is_active and 'proposal_approval' = any (r.modules)
  `
  for (const approver of approvers) {
    await notify(db, p.id, approver.username, 'Proposal Pending Approval', `Proposal for ${p.lead_name} requires authority signoff.`)
  }
}

export async function resolveAssignee(db: Db, username: string): Promise<void> {
  const rows = await db<{ modules: string[] }[]>`
    select r.modules from public.users u join public.roles r on r.id = u.role
    where u.username = ${username} and u.is_active
  `
  if (!rows[0]) throw badRequest('Selected team member is inactive or does not exist.')
  if (!rows[0].modules.includes('proposals')) throw badRequest('Selected team member does not have proposal access.')
}

export async function displayNames(db: Db, usernames: Iterable<string>): Promise<Map<string, string>> {
  const wanted = [...new Set([...usernames].filter(Boolean))]
  const names = new Map<string, string>()
  if (wanted.length === 0) return names
  const rows = await db<{ username: string; name: string }[]>`
    select username, name from public.users where username in ${db(wanted)}
  `
  for (const row of rows) names.set(row.username, row.name)
  return names
}

export function displayName(names: Map<string, string>, username: string): string {
  if (username === '') return ''
  return names.get(username) || username
}

export interface ActivityRow {
  id: string
  type: string
  actor: string
  description: string
  email_html: string
  old_value: string
  new_value: string
  proposal: string | null
  created: Date
}

export interface StatusRow {
  id: string
  name: string
  slug: string
  is_system: boolean
  sort_order: number
}
