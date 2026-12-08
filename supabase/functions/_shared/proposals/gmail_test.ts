import { assertEquals, assertThrows } from '@std/assert'
import { base64URL } from '../gmail.ts'
import { addressOf, decodeBase64URL, type GmailMessage, parseGmailMessage, replyDescription } from './gmail.ts'

const encode = (text: string) => base64URL(text)

const inbound: GmailMessage = {
  id: 'inbound',
  payload: {
    mimeType: 'multipart/mixed',
    headers: [
      { name: 'From', value: 'Client <client@example.test>' },
      { name: 'To', value: 'Sales <sales@acme.test>' },
      { name: 'Subject', value: 'Re: Proposal' },
      { name: 'Date', value: 'Wed, 21 Oct 2026 10:00:00 +0000' },
    ],
    parts: [
      { mimeType: 'text/plain', body: { data: encode('Please update scope') } },
      { mimeType: 'text/html', body: { data: encode('<p>Please update scope</p>') } },
      { mimeType: 'application/pdf', filename: 'reply.pdf', body: { attachmentId: 'att', size: 4 } },
    ],
  },
}

Deno.test('parseGmailMessage reads headers, bodies and attachments', () => {
  const message = parseGmailMessage(inbound, 'sales@acme.test')
  assertEquals(message.gmail_id, 'inbound')
  assertEquals(message.sender, 'Client <client@example.test>')
  assertEquals(message.to, 'Sales <sales@acme.test>')
  assertEquals(message.subject, 'Re: Proposal')
  assertEquals(message.date, 'Wed, 21 Oct 2026 10:00:00 +0000')
  assertEquals(message.body_text, 'Please update scope')
  assertEquals(message.body_html, '<p>Please update scope</p>')
  assertEquals(message.is_outbound, false)
  assertEquals(message.attachments, [{ filename: 'reply.pdf', attachment_id: 'att', mime_type: 'application/pdf', size: 4 }])
})

Deno.test('parseGmailMessage marks messages from the sender as outbound', () => {
  const outbound = parseGmailMessage({
    id: 'outbound',
    payload: { mimeType: 'text/plain', headers: [{ name: 'From', value: 'Sales <SALES@acme.test>' }], body: { data: encode('Sent') } },
  }, 'sales@acme.test')
  assertEquals(outbound.is_outbound, true)
  assertEquals(outbound.body_text, 'Sent')
  assertEquals(outbound.attachments, [])
})

Deno.test('parseGmailMessage fails on corrupt bodies', () => {
  assertThrows(() => parseGmailMessage({ payload: { mimeType: 'text/plain', body: { data: 'a+b/' } } }, ''))
})

Deno.test('replyDescription trims long previews to 200 characters', () => {
  const message = parseGmailMessage(inbound, 'sales@acme.test')
  assertEquals(replyDescription(message), 'Reply received from Client <client@example.test>\n\nPreview: Please update scope')
  const long = { ...message, body_text: 'word '.repeat(100) }
  const preview = replyDescription(long).split('Preview: ')[1]
  assertEquals(Array.from(preview).length, 200)
  assertEquals(preview.endsWith('...'), true)
  assertEquals(replyDescription({ ...message, body_text: '', body_html: '' }), 'Reply received from Client <client@example.test>')
})

Deno.test('decodeBase64URL accepts padded and unpadded data', () => {
  assertEquals(new TextDecoder().decode(decodeBase64URL('JVBERg')), '%PDF')
  assertEquals(new TextDecoder().decode(decodeBase64URL('JVBERg==')), '%PDF')
  assertThrows(() => decodeBase64URL('JVB+Rg'))
})

Deno.test('addressOf extracts the mailbox', () => {
  assertEquals(addressOf('Client <client@example.test>'), 'client@example.test')
  assertEquals(addressOf('client@example.test'), 'client@example.test')
  assertEquals(addressOf('"Doe, Jane" <jane@example.test>'), 'jane@example.test')
  assertEquals(addressOf('nobody'), '')
})
