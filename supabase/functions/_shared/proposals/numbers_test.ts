import { assertEquals, assertThrows } from '@std/assert'
import { ApiError } from '../http.ts'
import { claimProposalNumber, formatProposalNumber, parseProposalNumber, proposalNumberPrefix } from './numbers.ts'

Deno.test('parseProposalNumber reads typed proposal numbers', () => {
  const cases: Record<string, number> = {
    'ACME/023': 23, ' acme L / 9 ': 9, 'ACMEL023': 23, '23': 23, 'PROP-007': 7, 'ACME/0': 0, 'oops': 0, '1000000': 0, '': 0,
  }
  for (const [raw, want] of Object.entries(cases)) assertEquals(parseProposalNumber(raw), want, raw)
})

Deno.test('formatProposalNumber pads to three digits', () => {
  assertEquals(formatProposalNumber(7, 'ACME'), 'ACME/007')
  assertEquals(formatProposalNumber(1234, 'ACME'), 'ACME/1234')
})

Deno.test('claimProposalNumber allocates, reuses and rejects numbers', () => {
  const existing = [
    { id: 'a', proposal_number: 'ACME/004' },
    { id: 'b', proposal_number: 'PROP/011' },
    { id: 'c', proposal_number: '' },
  ]
  assertEquals(claimProposalNumber('', existing, '', 'ACME'), 'ACME/012')
  assertEquals(claimProposalNumber('5', existing, '', 'ACME'), 'ACME/005')
  assertEquals(claimProposalNumber('ACME/004', existing, 'a', 'ACME'), 'ACME/004')
  const taken = assertThrows(() => claimProposalNumber('acme 4', existing, '', 'ACME'), ApiError)
  assertEquals([taken.status, taken.message], [409, 'Proposal number is already in use.'])
  const invalid = assertThrows(() => claimProposalNumber('nope', existing, '', 'ACME'), ApiError)
  assertEquals([invalid.status, invalid.message], [400, 'Proposal number must look like ACME/023.'])
})

Deno.test('proposalNumberPrefix comes from PROPOSAL_NUMBER_PREFIX', () => {
  const previous = Deno.env.get('PROPOSAL_NUMBER_PREFIX')
  try {
    Deno.env.delete('PROPOSAL_NUMBER_PREFIX')
    assertEquals(proposalNumberPrefix(), 'PROP')
    Deno.env.set('PROPOSAL_NUMBER_PREFIX', 'acme-1')
    assertEquals(proposalNumberPrefix(), 'ACME')
  } finally {
    if (previous === undefined) Deno.env.delete('PROPOSAL_NUMBER_PREFIX')
    else Deno.env.set('PROPOSAL_NUMBER_PREFIX', previous)
  }
})
