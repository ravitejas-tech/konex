import api from '../api/proposals'
import pipelineApi from '../api/pipeline'
import type { Proposal } from '../types'
import type { DealProposalSummary } from '../types/pipeline'

/** Pipeline stage where a deal carries its proposal: number, sent date, SOW. */
export const PROPOSAL_SENT_STAGE = 'proposal_sent'

/** Pipeline stage where a deal is ready for a proposal to be drafted — moving a deal here offers to create one. */
export const PROPOSAL_REQUEST_STAGE = 'proposal_request'

/** Proposal details entered on a Proposal Sent deal (create form or Edit Deal panel). */
export interface DealProposalDraft {
  proposalNumber: string
  /** `YYYY-MM-DD`; empty when unknown */
  sentDate: string
  /** New or replacement SOW PDF chosen in the form */
  sowFile: File | null
}

export const emptyDealProposalDraft = (proposalNumber = ''): DealProposalDraft => ({
  proposalNumber,
  sentDate: '',
  sowFile: null,
})

/** Sent dates are stored as midnight UTC, so the UTC day is the day that was entered. */
const toDateInput = (iso?: string | null) => (iso ? new Date(iso).toISOString().split('T')[0] : '')

/** True once something beyond the suggested number was entered — only then is a proposal recorded. */
export const hasProposalInput = (draft: DealProposalDraft, suggestedNumber?: string) =>
  !!(draft.sentDate || draft.sowFile) ||
  (!!draft.proposalNumber.trim() && draft.proposalNumber.trim() !== (suggestedNumber ?? '').trim())

/** The form state for a proposal already saved in Konex. */
export const draftFromProposal = (p: Proposal): DealProposalDraft => ({
  proposalNumber: p.proposal_number ?? '',
  sentDate: toDateInput(p.sent_at),
  sowFile: null,
})

/** Proposals sent outside Konex are edited here; ones sent through Konex change only by revision. */
export const isEditableHere = (p?: Pick<Proposal, 'proposal_type'> | DealProposalSummary | null) =>
  !p || p.proposal_type === 'manually_added'

/** The SOW PDF stored with a proposal, if one was uploaded. */
export const sowFileName = (p?: { saved_attachments?: string[] } | null): string | null =>
  (p?.saved_attachments ?? []).find((f) => f.toLowerCase().endsWith('.pdf')) ?? null

/** Record a proposal already sent to the client (no email is sent) on a deal. */
export const addExistingProposal = (dealId: string, draft: DealProposalDraft) => {
  const form = new FormData()
  form.append('deal_id', String(dealId))
  if (draft.proposalNumber.trim()) form.append('proposal_number', draft.proposalNumber.trim())
  if (draft.sentDate) form.append('sent_date', draft.sentDate)
  if (draft.sowFile) form.append('attachment', draft.sowFile)
  return api.post<Proposal>('/proposals/add', form, { headers: { 'Content-Type': 'multipart/form-data' } })
}

/** Send only what changed on a proposal sent outside Konex; resolves to null when nothing did. */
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
  if (draft.sowFile) set('sow', draft.sowFile)
  if (!changed) return Promise.resolve(null)
  return api.patch<Proposal>(`/proposals/${proposal.id}/manual`, form, {
    headers: { 'Content-Type': 'multipart/form-data' },
  })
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
