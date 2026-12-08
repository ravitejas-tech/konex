import { useRef, useState } from 'react'
import toast from 'react-hot-toast'
import api from '../api/proposals'
import type { Proposal } from '../types'
import type { PipelineItem } from '../types/pipeline'
import {
  PROPOSAL_SENT_STAGE, emptyDealProposalDraft, draftFromProposal, hasProposalInput, isEditableHere,
  addExistingProposal, updateExistingProposal, dealAmountFromCommercials, parsePdfData,
  type DealProposalDraft,
} from './dealProposal'

/** The proposal part of an Edit Deal form (board panel and deal page): loads the deal's
 *  proposal, holds what the form shows, derives the deal amount and saves it after the deal. */
export const useDealProposalEditor = (deal: PipelineItem | null) => {
  const [proposal, setProposal] = useState<Proposal | null>(null)
  const [draft, setDraft] = useState<DealProposalDraft>(() => emptyDealProposalDraft())
  const [suggestedNumber, setSuggestedNumber] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  // The deal the form is open for — a response for another (earlier) deal is dropped
  const openFor = useRef<string | null>(null)

  /** `onPdfCompany`: the company read from an added proposal's PDF, for a deal that has none. */
  const load = async (d: PipelineItem, onPdfCompany?: (company: string) => void) => {
    openFor.current = d.id
    setProposal(null)
    setDraft(emptyDealProposalDraft())
    setSuggestedNumber('')
    setError(null)
    setLoading(true)
    const stillOpen = () => openFor.current === d.id
    try {
      if (d.proposal) {
        const { data } = await api.get<Proposal>(`/proposals/${d.proposal.id}`)
        if (!stillOpen()) return
        setProposal(data)
        setDraft(draftFromProposal(data))
        const pdfCompany = data.proposal_type === 'manually_added' ? parsePdfData(data.pdf_data_json)?.proposal_for?.trim() : undefined
        if (pdfCompany && !d.company?.trim()) onPdfCompany?.(pdfCompany)
      } else if (d.stage === PROPOSAL_SENT_STAGE) {
        const { data } = await api.get<{ proposal_number: string }>('/proposals/next-number')
        if (!stillOpen()) return
        setSuggestedNumber(data.proposal_number)
        setDraft(emptyDealProposalDraft(data.proposal_number))
      }
    } catch (err: any) {
      if (stillOpen()) setError(err?.response?.data?.detail || 'Could not load the proposal of this deal')
    } finally {
      if (stillOpen()) setLoading(false)
    }
  }

  const release = () => {
    openFor.current = null
  }

  const show = !!deal && (!!deal.proposal || deal.stage === PROPOSAL_SENT_STAGE)
  const readOnly = !!proposal && !isEditableHere(proposal)
  const draftAmount = show && !loading && !error ? dealAmountFromCommercials(draft) : null
  // Sent through Scoutr: the server keeps the amount at the sent version's total (the draft
  // may hold an unsent revision), so use what the deal has rather than recomputing it
  const amount = draftAmount != null && readOnly ? (deal?.amount ?? null) : draftAmount

  /** Saves the proposal part after the deal; false when it failed (nothing of it was saved). */
  const save = async (dealId: string): Promise<boolean> => {
    if (!show || readOnly || error || loading) return true
    try {
      if (proposal) await updateExistingProposal(proposal, draft)
      else if (hasProposalInput(draft, suggestedNumber)) await addExistingProposal(dealId, draft)
      return true
    } catch (err: any) {
      toast.error(`Deal saved, but the proposal was not: ${err?.response?.data?.detail || 'unknown error'}`, { duration: 7000 })
      return false
    }
  }

  return { proposal, draft, setDraft, error, loading, show, readOnly, amount, load, release, save }
}

export type DealProposalEditor = ReturnType<typeof useDealProposalEditor>
