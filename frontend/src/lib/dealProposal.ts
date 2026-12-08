import api from '../api/proposals'
import pipelineApi from '../api/pipeline'
import type { Proposal } from '../types'
import type { DealProposalSummary } from '../types/pipeline'
import { DEFAULT_THOB_PROPOSAL_DATA, type CommercialAndTimeline, type ThobProposalData } from '../types/thob_proposal'

/** Pipeline stage where a deal carries its proposal: commercials, number, sent date, SOW. */
export const PROPOSAL_SENT_STAGE = 'proposal_sent'

/** Pipeline stage where a deal is ready for a proposal to be drafted — moving a deal here offers to create one. */
export const PROPOSAL_REQUEST_STAGE = 'proposal_request'

/** Proposal details entered on a Proposal Sent deal (create form or Edit Deal panel). */
export interface DealProposalDraft {
  proposalNumber: string
  /** `YYYY-MM-DD`; empty when unknown */
  sentDate: string
  /** PDF data holding the commercial details; null until commercials are entered */
  pdfData: ThobProposalData | null
  /** New or replacement SOW PDF chosen in the form */
  sowFile: File | null
}

export const emptyDealProposalDraft = (proposalNumber = ''): DealProposalDraft => ({
  proposalNumber,
  sentDate: '',
  pdfData: null,
  sowFile: null,
})

/** Sent dates are stored as midnight UTC, so the UTC day is the day that was entered. */
const toDateInput = (iso?: string | null) => (iso ? new Date(iso).toISOString().split('T')[0] : '')

export const parsePdfData = (json?: string | null): ThobProposalData | null => {
  if (!json) return null
  try {
    const data = JSON.parse(json)
    return data && typeof data === 'object' ? (data as ThobProposalData) : null
  } catch {
    return null
  }
}

/** True once something beyond the suggested number was entered — only then is a proposal recorded. */
export const hasProposalInput = (draft: DealProposalDraft, suggestedNumber?: string) =>
  !!(draft.sentDate || draft.pdfData || draft.sowFile) ||
  (!!draft.proposalNumber.trim() && draft.proposalNumber.trim() !== (suggestedNumber ?? '').trim())

/** The form state for a proposal already saved in Scoutr. */
export const draftFromProposal = (p: Proposal): DealProposalDraft => ({
  proposalNumber: p.proposal_number ?? '',
  sentDate: toDateInput(p.sent_at),
  pdfData: parsePdfData(p.pdf_data_json),
  sowFile: null,
})

/** Proposals sent outside Scoutr are edited here; ones sent through Scoutr change only by revision. */
export const isEditableHere = (p?: Pick<Proposal, 'proposal_type'> | DealProposalSummary | null) =>
  !p || p.proposal_type === 'manually_added'

/** One-time + subscription totals, as printed in the PDF — the value of the deal. */
export const commercialTotal = (c?: Partial<CommercialAndTimeline> | null): number =>
  (Number(c?.one_time_pricing?.total_payable) || 0) + (Number(c?.monthly_pricing?.total_payable) || 0)

/** A deal with commercials is worth their total payable; null when there are none to go by. */
export const dealAmountFromCommercials = (draft: DealProposalDraft): number | null => {
  const total = commercialTotal(draft.pdfData?.commercial_and_timeline)
  return total > 0 ? total : null
}

/** What the PDF editor opens with: the saved commercials, else the defaults addressed to this deal. */
export const editorInitialData = (
  deal: { title?: string; company?: string; contact_name?: string },
  draft: DealProposalDraft,
): Partial<ThobProposalData> => {
  const base: Partial<ThobProposalData> = draft.pdfData ?? {
    proposal_for: deal.company || deal.title || '',
    client_name: deal.contact_name || '',
    client_contact_person: deal.contact_name || '',
  }
  return { ...base, proposal_number: draft.proposalNumber || base.proposal_number || '' }
}

/** The SOW PDF stored with a proposal, if one was uploaded. */
export const sowFileName = (p?: { saved_attachments?: string[] } | null): string | null =>
  (p?.saved_attachments ?? []).find((f) => f.toLowerCase().endsWith('.pdf')) ?? null

const pdfDataJson = (draft: DealProposalDraft) =>
  draft.pdfData ? JSON.stringify({ ...draft.pdfData, proposal_number: draft.proposalNumber.trim() }) : null

/** Record a proposal already sent to the client (no email is sent) on a deal. */
export const addExistingProposal = (dealId: string, draft: DealProposalDraft) => {
  const form = new FormData()
  form.append('deal_id', String(dealId))
  if (draft.proposalNumber.trim()) form.append('proposal_number', draft.proposalNumber.trim())
  if (draft.sentDate) form.append('sent_date', draft.sentDate)
  const json = pdfDataJson(draft)
  if (json) form.append('pdf_data_json', json)
  if (draft.sowFile) form.append('attachment', draft.sowFile)
  return api.post<Proposal>('/proposals/add', form, { headers: { 'Content-Type': 'multipart/form-data' } })
}

/** Send only what changed on a proposal sent outside Scoutr; resolves to null when nothing did. */
export const updateExistingProposal = (proposal: Proposal, draft: DealProposalDraft) => {
  const original = draftFromProposal(proposal)
  const form = new FormData()
  let changed = false
  const set = (key: string, value: string | Blob) => {
    form.append(key, value)
    changed = true
  }
  if (draft.proposalNumber.trim() && draft.proposalNumber.trim() !== original.proposalNumber) {
    set('proposal_number', draft.proposalNumber.trim())
  }
  if (draft.sentDate !== original.sentDate) set('sent_date', draft.sentDate)
  const json = pdfDataJson(draft)
  if (json && json !== pdfDataJson({ ...original, proposalNumber: draft.proposalNumber })) set('pdf_data_json', json)
  if (draft.sowFile) set('sow', draft.sowFile)
  if (!changed) return Promise.resolve(null)
  return api.patch<Proposal>(`/proposals/${proposal.id}/manual`, form, {
    headers: { 'Content-Type': 'multipart/form-data' },
  })
}

/** What `POST /proposals/extract-pdf` read from a sent proposal PDF. */
export interface ExtractedProposalPdf {
  found: string[]
  proposal_number?: string
  /** `YYYY-MM-DD` */
  sent_date?: string
  /** Cover date as printed, e.g. "Oct 9, 2026" */
  date?: string
  proposal_for?: string
  /** "Prepared for" as printed */
  client_contact_person?: string
  /** The client's person: signatory, else "represented by", else "Prepared for" */
  contact_name?: string
  client_city?: string
  client_name?: string
  executive_name?: string
  scope_of_work?: Partial<ThobProposalData['scope_of_work']>
  commercial_and_timeline?: Partial<CommercialAndTimeline>
  billing_schedule?: Partial<ThobProposalData['billing_schedule']>
}

export const extractProposalPdf = (file: File) => {
  const form = new FormData()
  form.append('file', file)
  return api
    .post<ExtractedProposalPdf>('/proposals/extract-pdf', form, { headers: { 'Content-Type': 'multipart/form-data' } })
    .then((r) => r.data)
}

const withoutLinks = (s: string) => s.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')

/** Values read from the PDF, keeping the form's version of a text whose only difference is
 *  its links — PDFs often drop link targets, the stored `[text](url)` keeps them. */
const mergeRead = (base: unknown, read: unknown): unknown => {
  if (typeof read === 'string') {
    return typeof base === 'string' && withoutLinks(base) === withoutLinks(read) ? base : read
  }
  if (Array.isArray(read)) {
    return read.map((v, i) => mergeRead(Array.isArray(base) ? base[i] : undefined, v))
  }
  if (read && typeof read === 'object') {
    const b = base && typeof base === 'object' && !Array.isArray(base) ? (base as Record<string, unknown>) : {}
    const out: Record<string, unknown> = { ...b }
    Object.entries(read as Record<string, unknown>).forEach(([k, v]) => {
      if (v !== undefined) out[k] = mergeRead(b[k], v)
    })
    return out
  }
  return read
}

const PDF_DATA_KEYS = [
  'proposal_for', 'date', 'client_contact_person', 'client_city', 'client_name', 'executive_name',
  'scope_of_work', 'commercial_and_timeline', 'billing_schedule',
] as const

/** The PDF is what the client received, so everything read from it replaces the form's values. */
export const applyExtractedPdf = (
  draft: DealProposalDraft,
  extracted: ExtractedProposalPdf,
  deal: { title?: string; company?: string; contact_name?: string },
): DealProposalDraft => {
  const read: Partial<Record<(typeof PDF_DATA_KEYS)[number], unknown>> = {}
  PDF_DATA_KEYS.forEach((key) => {
    if (extracted[key] !== undefined) read[key] = extracted[key]
  })
  // Names alone don't make a proposal record — only real content (pricing, scope, terms, billing)
  const hasContent = !!(extracted.commercial_and_timeline || extracted.scope_of_work || extracted.billing_schedule)
  const base = { ...DEFAULT_THOB_PROPOSAL_DATA, ...editorInitialData(deal, draft) } as ThobProposalData
  return {
    ...draft,
    proposalNumber: extracted.proposal_number || draft.proposalNumber,
    sentDate: extracted.sent_date || draft.sentDate,
    pdfData: hasContent ? (mergeRead(base, read) as ThobProposalData) : draft.pdfData,
  }
}

type DealNameFields = { title?: string; company?: string; contact_name?: string; city?: string }

/** Deal fields the PDF can fill — only ones left empty; nothing typed is replaced. */
export const dealFieldsFromPdf = (deal: DealNameFields, extracted: ExtractedProposalPdf): DealNameFields => {
  const company = extracted.proposal_for?.trim()
  const contact = extracted.contact_name?.trim()
  const updates: DealNameFields = {}
  if (!deal.company?.trim() && company) updates.company = company
  if (!deal.contact_name?.trim() && contact) updates.contact_name = contact
  if (!deal.city?.trim() && extracted.client_city?.trim()) updates.city = extracted.client_city.trim()
  if (!deal.title?.trim()) {
    // Same "Contact - Company" naming as the other deals on the board
    const title = [contact || deal.contact_name?.trim(), company || deal.company?.trim()].filter(Boolean).join(' - ')
    if (title) updates.title = title
  }
  return updates
}

const normalName = (s: string) => s.toLowerCase().replace(/^(mr|mrs|ms|dr)\.?\s+/, '').replace(/\s+/g, ' ').trim()

/** The PDF was prepared for someone else than the deal's contact (e.g. the wrong PDF was picked). */
export const pdfClientMismatch = (pdfClient?: string, dealContact?: string): boolean => {
  if (!pdfClient?.trim() || !dealContact?.trim()) return false
  const a = normalName(pdfClient)
  const b = normalName(dealContact)
  return !a.includes(b) && !b.includes(a)
}

/** `GET /proposals/number-check` — whether a typed number is free, and who holds it when not. */
export interface ProposalNumberCheck {
  valid: boolean
  available: boolean
  proposal_number?: string
  next_number?: string
  holder?: { id: string; company: string; lead_name: string; deal_id: string | null; deal_title: string | null }
}

export const checkProposalNumber = (number: string, excludeId?: string) =>
  api
    .get<ProposalNumberCheck>('/proposals/number-check', { params: { number, exclude_id: excludeId } })
    .then((r) => r.data)

/** The SOW stored with a proposal, as a File the PDF reader accepts — no re-upload needed. */
export const fetchSavedPdf = async (proposalId: string, filename: string): Promise<File> => {
  const res = await api.get(`/proposals/${proposalId}/saved-attachments/${encodeURIComponent(filename)}`, {
    responseType: 'blob',
  })
  return new File([res.data], filename, { type: 'application/pdf' })
}

/** A lead that looks like the deal's client; `email` matches are certain, the rest are suggestions. */
export interface LeadMatch {
  id: string
  name: string
  email: string
  company?: string | null
  match: 'email' | 'name' | 'company'
}

export const findLeadMatches = (params: { email?: string; name?: string; company?: string }) =>
  pipelineApi.get<LeadMatch[]>('/pipeline/lead-matches', { params }).then((r) => r.data)
