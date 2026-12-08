import { env } from '../env.ts'
import { badRequest, conflict } from '../http.ts'

const DEFAULT_PREFIX = 'PROP'
const NUMBER_PATTERN = /^\s*(?:[A-Za-z][A-Za-z\s]*?\s*[/-]?\s*)?(\d{1,6})\s*$/

export function proposalNumberPrefix(): string {
  return env('PROPOSAL_NUMBER_PREFIX').replace(/[^A-Za-z]/g, '').toUpperCase() || DEFAULT_PREFIX
}

export function parseProposalNumber(raw: string): number {
  const match = NUMBER_PATTERN.exec(raw)
  return match ? Number(match[1]) : 0
}

export function formatProposalNumber(n: number, prefix = proposalNumberPrefix()): string {
  return `${prefix}/${String(n).padStart(3, '0')}`
}

export interface NumberedProposal {
  id: string
  proposal_number: string
}

export function claimProposalNumber(
  raw: string,
  existing: NumberedProposal[],
  exclude = '',
  prefix = proposalNumberPrefix(),
): string {
  let n = parseProposalNumber(raw)
  if (raw.trim() !== '' && n === 0) throw badRequest(`Proposal number must look like ${prefix}/023.`)
  let highest = 0
  for (const row of existing) {
    const value = parseProposalNumber(row.proposal_number)
    highest = Math.max(highest, value)
    if (n > 0 && value === n && row.id !== exclude) throw conflict('Proposal number is already in use.')
  }
  if (n === 0) n = highest + 1
  return formatProposalNumber(n, prefix)
}
