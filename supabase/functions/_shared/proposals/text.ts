import { formatShortDate, parseLegacyDateTime } from './dates.ts'

const VARIABLE_PATTERN = /\{\s*([a-zA-Z0-9_]+)\s*\}/g

export const LEAD_VARIABLES = [
  'name', 'email', 'company', 'phone', 'title', 'industry', 'city', 'state', 'country', 'linkedin_url', 'website', 'category',
] as const

export function fillVariables(raw: string, variables: Record<string, string>): string {
  return raw.replace(VARIABLE_PATTERN, (token, key: string) => {
    const value = variables[key.trim().toLowerCase()]
    return value === undefined ? token : value
  })
}

export function statusSlug(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '')
}

export function folderSlug(company: string): string {
  const slug = company.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'client'
  return slug.slice(0, 60).replace(/^-+|-+$/g, '')
}

export function revisionEmailBody(leadName: string, version: number, senderName: string): string {
  const first = leadName.split(/\s+/).filter(Boolean)[0] ?? 'there'
  return `<p>Hi ${escapeHTML(first)},</p><p>Following our discussion, here is the revised proposal (version ${version}).</p>` +
    `<p>Happy to walk you through the changes. Let us know if you have any questions.</p><p>Regards,<br/>${escapeHTML(senderName)}</p>`
}

export function escapeHTML(value: string): string {
  return value.replace(/[&'<>"]/g, (ch) => ({ '&': '&amp;', "'": '&#39;', '<': '&lt;', '>': '&gt;', '"': '&#34;' })[ch]!)
}

export function stripReplyPrefix(subject: string): string {
  return subject.replace(/^(\s*re:\s*)+/i, '')
}

export function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, '\\$&')
}

const CLOSED_STATUSES = ['draft', 'signed', 'rejected', 'expired']

export function isClosedProposalStatus(status: string): boolean {
  return CLOSED_STATUSES.includes(status.trim().toLowerCase())
}

export function reminderMessage(p: { id: string; lead_name: string; deadline: string }): string {
  const leadName = p.lead_name.trim() || 'the client'
  let deadline = 'the deadline'
  let parsed: Date | null
  try {
    parsed = parseLegacyDateTime(p.deadline)
  } catch (err) {
    throw new Error(`parse deadline for proposal ${JSON.stringify(p.id)}: ${(err as Error).message}`)
  }
  if (parsed) deadline = formatShortDate(parsed)
  return `Time to follow up on the proposal for ${leadName} — response expected before ${deadline}.`
}
