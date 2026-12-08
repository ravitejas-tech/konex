import { assertEquals, assertRejects, assertThrows } from '@std/assert'
import { ApiError } from '../http.ts'
import { isSafeFilename, parseEmailList, parseProposalInput, readProposalForm, storageSafeFilename } from './input.ts'

Deno.test('parseProposalInput keeps allowlisted fields and ignores forged ones', () => {
  const input = parseProposalInput({
    lead_id: ' 42 ', deal_id: null, subject: 'Hi', cc_emails: ['a@acme.test', null], deadline: '2027-01-01',
    reminder_date: null, auto_send: false, created_by: 'forged', status: 'signed', approver_username: 'forged',
  }, 'Invalid proposal payload.')
  assertEquals(input.lead_id, '42')
  assertEquals(input.deal_id, '')
  assertEquals(input.subject, 'Hi')
  assertEquals(input.cc_emails, ['a@acme.test', ''])
  assertEquals(input.deadline, '2027-01-01')
  assertEquals(input.reminder_date, null)
  assertEquals(input.auto_send, false)
  assertEquals(input.status, 'signed')
  assertEquals('created_by' in input, false)
  assertEquals(parseProposalInput(null, 'x').auto_send, null)
})

Deno.test('parseProposalInput rejects wrongly typed fields', () => {
  for (const raw of [[], 'text', { subject: 1 }, { deadline: 5 }, { cc_emails: 'a@acme.test' }, { cc_emails: [1] }, { auto_send: 'yes' }]) {
    const error = assertThrows(() => parseProposalInput(raw, 'Invalid proposal payload.'), ApiError)
    assertEquals(error.message, 'Invalid proposal payload.')
  }
})

Deno.test('isSafeFilename rejects path-like names', () => {
  for (const name of ['../x', 'a/b', 'a\\b', '.', '..', '', 'a\nb', 'a\rb', 'a\x00b']) {
    assertEquals(isSafeFilename(name), false, JSON.stringify(name))
  }
  assertEquals(isSafeFilename('Scope of work (v2).pdf'), true)
})

Deno.test('storageSafeFilename keeps storage keys valid', () => {
  assertEquals(storageSafeFilename('Scope of work (v2).pdf'), 'Scope of work (v2).pdf')
  assertEquals(storageSafeFilename('Résumé #1?.pdf'), 'R_sum_ _1_.pdf')
})

Deno.test('readProposalForm reads files and the JSON payload', async () => {
  const form = new FormData()
  form.append('payload', JSON.stringify({ subject: 'Proposal', cc_emails: ['x@acme.test'] }))
  form.append('files', new File(['%PDF-1.7'], 'sow.pdf', { type: 'application/pdf' }))
  const input = await readProposalForm(form)
  assertEquals(input.subject, 'Proposal')
  assertEquals(input.uploads.map((u) => [u.name, u.contentType, u.content.length]), [['sow.pdf', 'application/pdf', 8]])
})

Deno.test('readProposalForm enforces field names, filenames, size and payload', async () => {
  const wrongField = new FormData()
  wrongField.append('pdf', new File(['x'], 'a.pdf'))
  assertEquals((await assertRejects(() => readProposalForm(wrongField), ApiError)).message, 'Unexpected proposal file field.')

  const badName = new FormData()
  badName.append('files', new File(['x'], '..'))
  assertEquals((await assertRejects(() => readProposalForm(badName), ApiError)).message, 'Invalid attachment filename.')

  const tooLarge = new FormData()
  tooLarge.append('files', new File([new Uint8Array(15 * 1024 * 1024 + 1)], 'big.bin'))
  assertEquals((await assertRejects(() => readProposalForm(tooLarge), ApiError)).message, 'Attachments exceed the 15 MB total limit.')

  const badPayload = new FormData()
  badPayload.append('payload', '{oops')
  assertEquals((await assertRejects(() => readProposalForm(badPayload), ApiError)).message, 'payload must be valid JSON.')

  const empty = await readProposalForm(new FormData())
  assertEquals(empty.uploads.length, 0)
})

Deno.test('parseEmailList splits stored CC/BCC values', () => {
  assertEquals(parseEmailList('a@acme.test, b@acme.test,,'), ['a@acme.test', 'b@acme.test'])
  assertEquals(parseEmailList(''), [])
})
