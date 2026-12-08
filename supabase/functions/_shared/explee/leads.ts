import { trimSpace } from '../pipeline/values.ts'
import { leadOutreachPriority } from '../pipeline/outreach.ts'
import type { ExpleeHotLead, ExpleeThreadMessage } from './client.ts'
import { expleeLeadNote, stripQuotedReply } from './text.ts'

export const EXPLEE_SOURCE = 'explee'
export const EXPLEE_LEAD_SOURCE = 'Explee'

type Row = Record<string, unknown>

export interface HotLeadMerge {
  created: boolean
  values: Record<string, string>
  alreadyQualified: boolean
}

/** Maps a hot lead onto a new or existing lead, filling only what Konex does not know yet so edits made in Konex win. */
export function mergeHotLead(existing: Row | null, hot: ExpleeHotLead): HotLeadMerge {
  const email = trimSpace(hot.email).toLowerCase()
  const lead: Record<string, string> = {}
  const current = (field: string): string => (field in lead ? lead[field] : String(existing?.[field] ?? ''))
  const fill = (field: string, value: string) => {
    const trimmed = trimSpace(value)
    if (trimmed !== '' && trimSpace(current(field)) === '') lead[field] = trimmed
  }

  if (existing === null) {
    lead.email = email
    lead.source = EXPLEE_LEAD_SOURCE
    lead.status = 'replied'
    lead.notes = expleeLeadNote(hot)
  }
  fill('name', hot.name)
  fill('name', email)
  fill('company', hot.company_name)
  fill('title', hot.job_title)
  fill('phone', hot.phone)
  fill('country', hot.country)
  fill('linkedin_url', hot.linkedin_url)
  const domain = trimSpace(hot.company_domain)
  if (domain !== '') fill('website', `https://${domain}`)
  lead.explee_person_id = hot.person_id
  lead.explee_campaign_id = String(hot.campaign_id)
  const alreadyQualified = leadOutreachPriority(current('tag')) !== null
  if (!alreadyQualified) lead.tag = 'Hot'

  if (existing === null) return { created: true, values: lead, alreadyQualified }
  const changed = Object.entries(lead).filter(([field, value]) => String(existing[field] ?? '') !== value)
  return { created: false, values: Object.fromEntries(changed), alreadyQualified }
}

export function messageValues(message: ExpleeThreadMessage, leadId: string): Row {
  const values: Row = {
    lead: leadId,
    direction: message.type,
    from_email: message.from_email,
    to_email: message.to_email,
    subject: message.subject,
    // Explee keeps the quoted thread under a reply; those emails are synced on their own.
    body_text: message.type === 'reply' ? stripQuotedReply(message.body_text) : message.body_text,
    intent: message.intent,
  }
  if (message.ts) values.sent_at = message.ts
  return values
}

function sameValue(a: unknown, b: unknown): boolean {
  if (a instanceof Date || b instanceof Date) {
    return a instanceof Date && b instanceof Date && a.getTime() === b.getTime()
  }
  return String(a ?? '') === String(b ?? '')
}

export function changedValues(existing: Row, values: Row): Row {
  return Object.fromEntries(Object.entries(values).filter(([field, value]) => !sameValue(existing[field], value)))
}
