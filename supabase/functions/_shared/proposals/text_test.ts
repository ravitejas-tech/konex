import { assertEquals, assertThrows } from '@std/assert'
import {
  escapeHTML, escapeLike, fillVariables, folderSlug, isClosedProposalStatus, reminderMessage, revisionEmailBody, statusSlug,
  stripReplyPrefix,
} from './text.ts'

Deno.test('fillVariables replaces known tokens case-insensitively', () => {
  const variables = { company: 'Acme', name: 'Jane', sender_name: 'Sales' }
  assertEquals(fillVariables('Hi {company}', variables), 'Hi Acme')
  assertEquals(fillVariables('<p>{ Name }, {SENDER_NAME}</p>', variables), '<p>Jane, Sales</p>')
  assertEquals(fillVariables('{unknown} {company', variables), '{unknown} {company')
})

Deno.test('statusSlug keeps the legacy slug shape', () => {
  assertEquals(statusSlug('Negotiating'), 'negotiating')
  assertEquals(statusSlug('On Hold'), 'on_hold')
  assertEquals(statusSlug('  -- Waiting / PO --'), 'waiting_po')
  assertEquals(statusSlug('!!!'), '')
})

Deno.test('folderSlug builds the storage folder suffix', () => {
  assertEquals(folderSlug('Acme Corp.'), 'acme-corp')
  assertEquals(folderSlug('***'), 'client')
  assertEquals(folderSlug('a'.repeat(59) + ' b'), 'a'.repeat(59))
  assertEquals(folderSlug('x'.repeat(80)).length, 60)
})

Deno.test('revisionEmailBody greets the first name and escapes HTML', () => {
  assertEquals(
    revisionEmailBody('Jane <Doe>', 2, 'Sales & Co'),
    '<p>Hi Jane,</p><p>Following our discussion, here is the revised proposal (version 2).</p>' +
      '<p>Happy to walk you through the changes. Let us know if you have any questions.</p><p>Regards,<br/>Sales &amp; Co</p>',
  )
  assertEquals(revisionEmailBody('', 3, '').startsWith('<p>Hi there,</p>'), true)
})

Deno.test('stripReplyPrefix removes repeated Re: prefixes', () => {
  assertEquals(stripReplyPrefix('Re: RE: re:Proposal'), 'Proposal')
  assertEquals(stripReplyPrefix('Proposal'), 'Proposal')
})

Deno.test('escapeHTML and escapeLike escape special characters', () => {
  assertEquals(escapeHTML(`<a href="x">'&'</a>`), '&lt;a href=&#34;x&#34;&gt;&#39;&amp;&#39;&lt;/a&gt;')
  assertEquals(escapeLike('50%_off\\'), '50\\%\\_off\\\\')
})

Deno.test('isClosedProposalStatus matches the scheduler rules', () => {
  const cases: Record<string, boolean> = {
    draft: true, signed: true, rejected: true, expired: true, ' Signed ': true, sent: false, custom: false,
  }
  for (const [status, want] of Object.entries(cases)) assertEquals(isClosedProposalStatus(status), want, status)
})

Deno.test('reminderMessage names the client and deadline', () => {
  assertEquals(
    reminderMessage({ id: 'p1', lead_name: ' Acme ', deadline: '2026-10-21 17:00:00 +0000 UTC' }),
    'Time to follow up on the proposal for Acme — response expected before Oct 21, 2026.',
  )
  assertEquals(
    reminderMessage({ id: 'p1', lead_name: '', deadline: '' }),
    'Time to follow up on the proposal for the client — response expected before the deadline.',
  )
  assertThrows(() => reminderMessage({ id: 'p1', lead_name: 'Acme', deadline: 'soon' }))
})
