import type { Db, Row } from '../db.ts'
import { attachmentNamesByFolder, proposalFolder } from './attachments.ts'
import { displayName, displayNames, fieldsOut, type ProposalRow, type VersionRow } from './records.ts'

const PROPOSAL_FIELDS = `lead_name lead_email sender_name sender_email cc_emails bcc_emails subject body_html body_text
  approver_username approved_at rejection_reason deadline reminder_date reminder_sent status assigned_accounts_user
  invoice_status project_manager project_status created_by created updated sent_at gmail_thread_id proposal_type
  proposal_number current_version`

const NAME_FIELDS: [keyof ProposalRow, string][] = [
  ['created_by', 'created_by_name'],
  ['approver_username', 'approver_name'],
  ['assigned_accounts_user', 'assigned_accounts_user_name'],
  ['project_manager', 'project_manager_name'],
]

type VersionSummary = Pick<VersionRow, 'proposal' | 'version_number' | 'sent_at' | 'change_note'>

export async function proposalOutputs(db: Db, proposals: ProposalRow[]): Promise<Row[]> {
  if (proposals.length === 0) return []
  const ids = proposals.map((p) => p.id)
  const names = await displayNames(db, proposals.flatMap((p) => NAME_FIELDS.map(([field]) => String(p[field]))))
  const slugs = [...new Set(proposals.map((p) => p.status))]
  const statuses = new Map(
    (await db<{ slug: string; name: string }[]>`select slug, name from public.proposal_statuses where slug in ${db(slugs)}`)
      .map((s) => [s.slug, s.name]),
  )
  const versions = await db<VersionSummary[]>`
    select proposal, version_number, sent_at, change_note from public.proposal_versions where proposal in ${db(ids)}
  `
  const attachments = await attachmentNamesByFolder(db, proposals.map(proposalFolder))
  return proposals.map((p) => {
    const out = fieldsOut(p, PROPOSAL_FIELDS)
    out.lead_id = p.lead
    out.deal_id = p.deal
    out.sender_account_id = p.sender_account
    out.template_id = p.template
    for (const [field, target] of NAME_FIELDS) out[target] = displayName(names, String(p[field]))
    out.status_label = statuses.get(p.status) ?? p.status.replaceAll('_', ' ')
    let count = 0
    let sent = false
    out.revision_note = null
    for (const v of versions) {
      if (v.proposal !== p.id) continue
      const current = v.version_number === p.current_version
      if (v.sent_at !== '') {
        count++
        if (current) sent = true
      }
      if (current) out.revision_note = v.change_note
    }
    if (p.proposal_type === 'manually_added') sent = p.sent_at !== ''
    out.version_count = count
    out.current_version_sent = sent
    out.saved_attachments = attachments.get(proposalFolder(p)) ?? []
    out.attachments_available = true
    out.thread_sync_available = true
    return out
  })
}

export async function proposalOutput(db: Db, p: ProposalRow): Promise<Row> {
  return (await proposalOutputs(db, [p]))[0]
}
