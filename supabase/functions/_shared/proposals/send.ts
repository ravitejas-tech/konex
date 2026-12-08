import type { Tx } from '../db.ts'
import { isValidEmail } from '../gmail.ts'
import { badRequest, notFound } from '../http.ts'
import { loadAttachments, proposalFolder } from './attachments.ts'
import { gmailAccessToken, proposalSender, sendGmailUpload, sentMessageIdHeader } from './gmail.ts'
import { parseEmailList } from './input.ts'
import { buildProposalMime, newMessageId } from './mime.ts'
import { findVersion, LOOKUP_ERROR, logActivity, type ProposalRow } from './records.ts'

export async function sendProposalVersion(tx: Tx, p: ProposalRow, actor: string): Promise<Partial<ProposalRow>> {
  const n = p.current_version
  const version = await findVersion(tx, p.id, n)
  if (version?.sent_at) throw badRequest('Only an approved, unsent version can be dispatched.')
  const revision = n > 1
  if (revision && !version) throw notFound(LOOKUP_ERROR)
  if (!isValidEmail(p.lead_email)) throw badRequest('The proposal lead has no valid email address.')

  const sender = await proposalSender(tx, p.sender_account)
  const token = await gmailAccessToken(sender)
  const attachments = await loadAttachments(tx, proposalFolder(p))
  const subject = revision && version ? version.subject : p.subject
  const html = revision && version ? version.body_html : p.body_html
  const messageId = newMessageId(sender.email)
  const raw = buildProposalMime({
    from: { name: sender.name, email: sender.email },
    to: { name: p.lead_name, email: p.lead_email },
    cc: parseEmailList(p.cc_emails),
    bcc: parseEmailList(p.bcc_emails),
    subject,
    html,
    text: revision ? '' : p.body_text,
    messageId,
    inReplyTo: revision ? p.gmail_message_id_header : '',
    attachments,
  })
  const threadId = revision ? p.gmail_thread_id : ''
  const sent = await sendGmailUpload(token, raw, threadId)
  const messageIdHeader = p.gmail_message_id_header || await sentMessageIdHeader(token, sent.id) || messageId

  const now = new Date().toISOString()
  const sentFields = {
    attachment_names: JSON.stringify(attachments.map((file) => file.filename)),
    gmail_message_id: sent.id,
    approver_username: p.approver_username,
    approved_at: p.approved_at,
    sent_by: actor,
    sent_at: now,
  }
  if (version) {
    await tx`update public.proposal_versions set ${tx(sentFields)} where id = ${version.id}`
  } else {
    await tx`
      insert into public.proposal_versions ${tx({
        ...sentFields, proposal: p.id, version_number: n, subject, body_html: html, created_by: p.created_by,
      })}
    `
  }
  const description = revision
    ? `Revision v${n} emailed to ${p.lead_email} in the original thread`
    : `Proposal emailed to ${p.lead_email}`
  await logActivity(tx, p.id, actor, 'proposal_sent', description, '', String(n))
  return {
    status: 'sent',
    sent_at: now,
    gmail_thread_id: p.gmail_thread_id || sent.threadId || threadId,
    gmail_message_id_header: messageIdHeader,
  }
}
