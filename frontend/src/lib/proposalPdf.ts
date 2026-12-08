/** File name of the generated proposal PDF — mirrors `proposal_pdf_filename` in
 *  the backend: `<PROPOSAL_NUMBER>_<company>_proposal.pdf`. */
export const proposalPdfFilename = (proposalNumber?: string, company?: string): string => {
  const number = (proposalNumber || '').replace(/[^A-Za-z0-9-]+/g, '-').replace(/^-+|-+$/g, '') || 'THB-000'
  const slug = (company || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'client'
  return `${number}_${slug}_proposal.pdf`
}
