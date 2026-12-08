import { assertEquals, assertStringIncludes } from '@std/assert'
import { buildEmailBlastMessage, emailSafeFormat } from '../gmail.ts'

Deno.test('emailSafeFormat is case-insensitive and leaves unknown tokens', () => {
  assertEquals(emailSafeFormat('Hello { NAME }, {company} {unknown}', { name: 'Ada', Company: 'Acme' }), 'Hello Ada, Acme {unknown}')
})

Deno.test('buildEmailBlastMessage includes formatted multipart content', () => {
  const raw = buildEmailBlastMessage(
    { name: 'Ada', email: 'ada@example.com', company: 'Acme' },
    'Hello {name}',
    '<p>{company}</p>',
    'Plain {company}',
    'Konex',
    'team@example.com',
  )
  const decoded = new TextDecoder().decode(Uint8Array.from(atob(raw.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0)))
  for (const expected of [
    'To: Ada <ada@example.com>',
    'From: Konex <team@example.com>',
    'multipart/alternative',
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Type: text/html; charset=UTF-8',
  ]) {
    assertStringIncludes(decoded, expected)
  }
})
