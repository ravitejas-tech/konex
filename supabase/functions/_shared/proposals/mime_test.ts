import { assert, assertEquals, assertStringIncludes, assertThrows } from '@std/assert'
import { buildProposalMime, contentDisposition, formatAddress, newMessageId, type ProposalMail } from './mime.ts'

function decodePart(raw: string, contentType: string): string {
  const start = raw.indexOf(`Content-Type: ${contentType}`)
  assert(start >= 0, `missing ${contentType} part`)
  const body = raw.slice(raw.indexOf('\r\n\r\n', start) + 4)
  const end = body.indexOf('--')
  const encoded = (end >= 0 ? body.slice(0, end) : body).replace(/\s+/g, '')
  return new TextDecoder().decode(Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0)))
}

const baseMail = (): ProposalMail => ({
  from: { name: 'Sales Team', email: 'sales@acme.test' },
  to: { name: 'Client Person', email: 'client@example.test' },
  cc: [],
  bcc: [],
  subject: 'Proposal for Acme',
  html: '<p>Hello</p>',
  text: '',
  messageId: '<konex.1@acme.test>',
  inReplyTo: '',
  attachments: [],
})

Deno.test('formatAddress quotes, encodes and validates', () => {
  assertEquals(formatAddress({ name: 'Client Person', email: 'c@acme.test' }), 'Client Person <c@acme.test>')
  assertEquals(formatAddress({ name: 'Doe, Jane', email: 'c@acme.test' }), '"Doe, Jane" <c@acme.test>')
  assertEquals(formatAddress({ name: 'Zoë', email: 'c@acme.test' }), '=?UTF-8?q?Zo=C3=AB?= <c@acme.test>')
  assertEquals(formatAddress({ name: '', email: 'c@acme.test' }), 'c@acme.test')
  assertEquals(formatAddress({ name: 'Evil\r\nBcc: x@y.z', email: 'c@acme.test' }), '"Evil Bcc: x@y.z" <c@acme.test>')
  assertThrows(() => formatAddress({ name: 'X', email: 'not-an-email' }))
})

Deno.test('a first send is a single HTML part with its own Message-ID', () => {
  const raw = buildProposalMime(baseMail())
  assertStringIncludes(raw, 'From: Sales Team <sales@acme.test>\r\n')
  assertStringIncludes(raw, 'To: Client Person <client@example.test>\r\n')
  assertStringIncludes(raw, 'Subject: Proposal for Acme\r\n')
  assertStringIncludes(raw, 'Message-ID: <konex.1@acme.test>\r\n')
  assertEquals(raw.includes('In-Reply-To'), false)
  assertEquals(raw.includes('multipart'), false)
  assertEquals(decodePart(raw, 'text/html'), '<p>Hello</p>')
})

Deno.test('revisions reply in the original thread', () => {
  const raw = buildProposalMime({ ...baseMail(), subject: 'Re: Proposal for Acme', inReplyTo: '<original@mail.gmail.com>' })
  assertStringIncludes(raw, 'In-Reply-To: <original@mail.gmail.com>\r\n')
  assertStringIncludes(raw, 'References: <original@mail.gmail.com>\r\n')
  assertStringIncludes(raw, 'Subject: Re: Proposal for Acme\r\n')
})

Deno.test('CC, BCC, text alternative and attachments are encoded', () => {
  const raw = buildProposalMime({
    ...baseMail(),
    cc: ['cc@acme.test'],
    bcc: ['bcc@acme.test'],
    text: 'Hello',
    subject: 'Angebot für Acme',
    attachments: [{ filename: 'Scope "v2".pdf', contentType: 'application/pdf', content: new TextEncoder().encode('%PDF-1.7') }],
  })
  assertStringIncludes(raw, 'Cc: cc@acme.test\r\n')
  assertStringIncludes(raw, 'Bcc: bcc@acme.test\r\n')
  assertStringIncludes(raw, 'Subject: =?UTF-8?q?Angebot_f=C3=BCr_Acme?=\r\n')
  assertStringIncludes(raw, 'Content-Type: multipart/mixed; boundary="konex-mixed-')
  assertStringIncludes(raw, 'Content-Type: multipart/alternative; boundary="konex-alt-')
  assertStringIncludes(raw, 'Content-Type: application/pdf; name="Scope \\"v2\\".pdf"\r\n')
  assertStringIncludes(raw, 'Content-Disposition: attachment; filename="Scope \\"v2\\".pdf"\r\n')
  assertEquals(decodePart(raw, 'text/plain'), 'Hello')
  assertEquals(decodePart(raw, 'application/pdf'), '%PDF-1.7')
  assert(raw.trimEnd().endsWith('--'))
})

Deno.test('contentDisposition encodes non-ASCII filenames', () => {
  assertEquals(contentDisposition('inline', 'a.pdf'), 'inline; filename="a.pdf"')
  assertEquals(contentDisposition('attachment', 'Zoë (1).pdf'), "attachment; filename*=UTF-8''Zo%C3%AB%20%281%29.pdf")
})

Deno.test('newMessageId uses the sender domain', () => {
  assert(/^<konex\.[0-9a-f-]{36}@acme\.test>$/.test(newMessageId('sales@acme.test')))
})
