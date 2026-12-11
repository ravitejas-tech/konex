import { assert, assertEquals, assertRejects, assertStringIncludes } from '@std/assert'
import {
  buildEmailBlastMessage,
  buildEmailBlastMime,
  emailSafeFormat,
  GmailTokenError,
  mailAttachment,
  refreshGmailAccessToken,
} from '../gmail.ts'

function decode(raw: string): string {
  return new TextDecoder().decode(Uint8Array.from(atob(raw.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0)))
}

function decodedBodies(message: string): string {
  return [...message.matchAll(/base64\r\n\r\n([A-Za-z0-9+/=\r\n]+)/g)]
    .map(([, body]) => new TextDecoder().decode(Uint8Array.from(atob(body.replace(/\r\n/g, '')), (c) => c.charCodeAt(0))))
    .join('\n')
}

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
  const decoded = decode(raw)
  for (const expected of [
    'To: Ada <ada@example.com>',
    'From: Konex <team@example.com>',
    'Subject: Hello Ada',
    'multipart/alternative',
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Type: text/html; charset=UTF-8',
  ]) {
    assertStringIncludes(decoded, expected)
  }
})

Deno.test('buildEmailBlastMessage can address a test copy to someone else', () => {
  const raw = buildEmailBlastMessage(
    { name: 'Ada', email: 'ada@example.com', phone: '', company: 'Acme' },
    'Hello {name}',
    '<p>{email} at {company}</p>',
    '',
    'Konex',
    'team@example.com',
    { name: 'Grace', email: 'grace@example.com' },
  )
  const decoded = decode(raw)
  assertStringIncludes(decoded, 'To: Grace <grace@example.com>')
  assertStringIncludes(decoded, 'Subject: Hello Ada')
  assertStringIncludes(decodedBodies(decoded), '<p>ada@example.com at Acme</p>')
})

Deno.test('buildEmailBlastMime wraps the message and its files in multipart/mixed', () => {
  const mime = buildEmailBlastMime(
    { name: 'Ada', email: 'ada@example.com' },
    'Hello {name}',
    '<p>Hi {name}</p>',
    'Hi {name}',
    'Konex',
    'team@example.com',
    undefined,
    [
      mailAttachment('brochure.pdf', 'application/pdf', new TextEncoder().encode('%PDF-1.4')),
      mailAttachment('Prix "été".txt', 'text/plain\r\nX-Evil: 1', new TextEncoder().encode('bonjour')),
    ],
  )
  const mixed = mime.match(/Content-Type: multipart\/mixed; boundary="([^"]+)"/)?.[1]
  assert(mixed)
  const parts = mime.split(`--${mixed}`)
  assertEquals(parts.length, 5)
  assertStringIncludes(parts[1], 'multipart/alternative')
  assertStringIncludes(parts[2], 'Content-Type: application/pdf; name="brochure.pdf"')
  assertStringIncludes(parts[2], 'Content-Disposition: attachment; filename="brochure.pdf"')
  assertStringIncludes(decodedBodies(parts[2]), '%PDF-1.4')
  const encoded = `=?UTF-8?B?${btoa(String.fromCharCode(...new TextEncoder().encode('Prix "été".txt')))}?=`
  assertStringIncludes(parts[3], `Content-Type: application/octet-stream; name="${encoded}"`)
  assert(!parts[3].includes('X-Evil'))
  assertEquals(parts[4], '--\r\n')
})

Deno.test('buildEmailBlastMime without files matches the plain message', () => {
  const args = [{ name: 'Ada', email: 'ada@example.com' }, 'Hi', '<p>Hi</p>', '', 'Konex', 'team@example.com'] as const
  const mime = buildEmailBlastMime({ ...args[0] }, args[1], args[2], args[3], args[4], args[5])
  assert(!mime.includes('multipart/mixed'))
  assertEquals(mime, decode(buildEmailBlastMessage({ ...args[0] }, args[1], args[2], args[3], args[4], args[5])))
})

async function withTokenResponse(status: number, body: unknown, run: () => Promise<void>) {
  const original = globalThis.fetch
  globalThis.fetch = () => Promise.resolve(new Response(JSON.stringify(body), { status }))
  try {
    await run()
  } finally {
    globalThis.fetch = original
  }
}

Deno.test('refreshGmailAccessToken flags revoked or expired grants for reconnection', async () => {
  await withTokenResponse(400, { error: 'invalid_grant', error_description: 'Token has been expired or revoked.' }, async () => {
    const err = await assertRejects(() => refreshGmailAccessToken('id', 'secret', 'refresh'), GmailTokenError)
    assertEquals([err.code, err.status, err.needsReconnect], ['invalid_grant', 400, true])
  })
  await withTokenResponse(401, { error: 'invalid_client' }, async () => {
    const err = await assertRejects(() => refreshGmailAccessToken('id', 'secret', 'refresh'), GmailTokenError)
    assertEquals(err.needsReconnect, false)
  })
  await withTokenResponse(200, { access_token: 'access' }, async () => {
    assert((await refreshGmailAccessToken('id', 'secret', 'refresh')) === 'access')
  })
})
