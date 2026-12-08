import toast from 'react-hot-toast'
import api from '../api/client'
import proposalApi, { type NativeProposal as Proposal } from '../api/proposals'

/** Days the client has to respond, counted from the latest sent version. */
export const DUE_DAYS = 30

/** Company printed on the proposal PDF; the lead name when there is no PDF data (manual uploads). */
export const proposalCompany = (p: Proposal): string => {
  try {
    const company = JSON.parse(p.pdf_data_json || '{}')?.proposal_for
    if (typeof company === 'string' && company.trim()) return company.trim()
  } catch {
    // unreadable PDF data — fall back to the lead
  }
  return p.lead_name
}

/** Sent date when sent, otherwise the creation date (flagged so the UI can label it). */
export const sentOrCreated = (p: Proposal) => ({ date: p.sent_at ?? p.created, isSent: !!p.sent_at })

/** `sent_at` moves on every send (revisions included), so this follows the latest version. */
export const proposalDueDate = (p: Proposal): string | undefined => {
  if (!p.sent_at) return undefined
  const due = new Date(p.sent_at)
  due.setDate(due.getDate() + DUE_DAYS)
  return due.toISOString()
}

/** API path of the PDF to show for a proposal, or null when it has none yet. */
export const proposalPdfPath = (
  p: Pick<Proposal, 'id' | 'proposal_type' | 'saved_attachments' | 'version_count' | 'sent_at'>,
): string | null => {
  if (p.proposal_type === 'manually_added') {
    const files = p.saved_attachments ?? []
    const file = files.find((f) => f.toLowerCase().endsWith('.pdf')) ?? files[0]
    return file ? `/proposals/${p.id}/saved-attachments/${encodeURIComponent(file)}` : null
  }
  // Versions are sent in order, so the latest sent one is version_count
  if (p.version_count > 0) return `/proposals/${p.id}/versions/${p.version_count}/pdf`
  return p.sent_at ? `/proposals/${p.id}/download-pdf` : null
}

/** Fetch with auth and open in a new tab. The tab is opened first so popup blockers allow it. */
export const openProposalPdf = async (path: string, native = false) => {
  const tab = window.open('', '_blank')
  try {
    const res = await (native ? proposalApi : api).get(path, { responseType: 'blob' })
    const url = URL.createObjectURL(res.data)
    if (tab) tab.location.href = url
    else window.location.assign(url)
    setTimeout(() => URL.revokeObjectURL(url), 60_000)
  } catch {
    tab?.close()
    toast.error('Could not open the proposal PDF')
  }
}
