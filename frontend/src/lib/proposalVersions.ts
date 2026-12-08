import type { NativeProposal as Proposal } from '../api/proposals'
import { proposalCompany } from './proposalDetails'

const DAY_MS = 24 * 60 * 60 * 1000

/** Cover label, mirroring the backend: "Version 2 · Oct 9, 2026". */
export const versionLabel = (n: number, when: Date = new Date()): string =>
  `Version ${n} · ${when.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}`

/** A sent, unsigned Scoutr proposal can be revised after negotiation. */
export const canStartRevision = (p: Proposal): boolean =>
  p.proposal_type !== 'manually_added' && p.current_version_sent && p.status !== 'signed'

/** A revision (v2+) is being drafted and hasn't been submitted for approval yet. */
export const isRevisionDraft = (p: Proposal): boolean =>
  p.current_version > 1 && !p.current_version_sent && p.status === 'draft'

/** Show the version chip once a proposal has more than one version. */
export const hasVersions = (p: Proposal): boolean => p.current_version > 1

/** New response window for a revision: same length as the original (sent → deadline), else 7 days. */
export const defaultRevisionDeadline = (p: Proposal): Date => {
  const window = p.deadline && p.sent_at
    ? new Date(p.deadline).getTime() - new Date(p.sent_at).getTime()
    : 0
  return new Date(Date.now() + (window > 0 ? window : 7 * DAY_MS))
}

/** Reminder halfway to the deadline. */
export const defaultRevisionReminder = (deadline: Date): Date =>
  new Date(Date.now() + (deadline.getTime() - Date.now()) / 2)

/** Plain text for editing an HTML email body in a textarea. */
export const htmlToText = (html: string): string =>
  html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>\s*/gi, '\n\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#x27;|&#39;/g, "'")
    .trim()

const escapeHtml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

/** Paragraphs from a textarea back into email HTML. */
export const textToHtml = (text: string): string =>
  text
    .trim()
    .split(/\n{2,}/)
    .map((para) => `<p>${escapeHtml(para).replace(/\n/g, '<br/>')}</p>`)
    .join('')

/** Fill `{name}`-style placeholders in an email template with this proposal's details;
 *  unknown placeholders are left as typed so they stay visible. */
export const fillProposalVariables = (text: string, p: Proposal): string => {
  const [firstName = '', ...rest] = (p.lead_name || '').trim().split(/\s+/)
  const vars: Record<string, string> = {
    name: p.lead_name,
    lead_name: p.lead_name,
    first_name: firstName,
    last_name: rest.join(' '),
    email: p.lead_email,
    company: proposalCompany(p),
    sender_name: p.sender_name,
    sender_email: p.sender_email,
    proposal_number: p.proposal_number ?? '',
    version: String(p.current_version),
  }
  return text.replace(/\{\{?\s*([a-zA-Z0-9_]+)\s*\}?\}/g, (match, key: string) => vars[key.toLowerCase()] ?? match)
}

/** Value for a datetime-local input. */
export const toLocalInputValue = (d: Date): string => {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`
}
