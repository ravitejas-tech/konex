import toast from 'react-hot-toast'
import proposalApi, { type NativeProposal as Proposal } from '../api/proposals'

/** Days the client has to respond, counted from the latest sent version. */
export const DUE_DAYS = 30

export const proposalCompany = (p: Proposal): string => p.lead_name

/** Sent date when sent, otherwise the creation date (flagged so the UI can label it). */
export const sentOrCreated = (p: Proposal) => ({ date: p.sent_at ?? p.created, isSent: !!p.sent_at })

/** `sent_at` moves on every send (revisions included), so this follows the latest version. */
export const proposalDueDate = (p: Proposal): string | undefined => {
  if (!p.sent_at) return undefined
  const due = new Date(p.sent_at)
  due.setDate(due.getDate() + DUE_DAYS)
  return due.toISOString()
}

/** File uploaded with a proposal sent outside Konex (its PDF, else its first file), or null. */
export const proposalFile = (
  p: Pick<Proposal, 'proposal_type' | 'saved_attachments'>,
): string | null => {
  if (p.proposal_type !== 'manually_added') return null
  const files = p.saved_attachments ?? []
  return files.find((f) => f.toLowerCase().endsWith('.pdf')) ?? files[0] ?? null
}

/** Fetch a saved attachment with auth and open it in a new tab. The tab is opened first so popup blockers allow it. */
export const openSavedAttachment = async (proposalId: string, filename: string) => {
  const tab = window.open('', '_blank')
  try {
    const res = await proposalApi.get<Blob>(
      `/proposals/${proposalId}/saved-attachments/${encodeURIComponent(filename)}`,
      { responseType: 'blob' },
    )
    const url = URL.createObjectURL(res.data)
    if (tab) tab.location.href = url
    else window.location.assign(url)
    setTimeout(() => URL.revokeObjectURL(url), 60_000)
  } catch {
    tab?.close()
    toast.error('Could not open the attachment')
  }
}
