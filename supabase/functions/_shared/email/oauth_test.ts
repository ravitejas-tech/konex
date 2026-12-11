import { assertEquals, assertMatch } from '@std/assert'
import { gmailAuthURL, randomOAuthStateID } from './oauth.ts'
import { senderPublicOutput } from './senders.ts'

Deno.test('gmailAuthURL asks for offline Gmail access with the state', () => {
  const url = new URL(gmailAuthURL('client-id', 'https://example.supabase.co/functions/v1/api/senders/gmail/callback', 'abc'))
  assertEquals(url.origin + url.pathname, 'https://accounts.google.com/o/oauth2/v2/auth')
  assertEquals(Object.fromEntries(url.searchParams), {
    access_type: 'offline',
    client_id: 'client-id',
    prompt: 'consent',
    redirect_uri: 'https://example.supabase.co/functions/v1/api/senders/gmail/callback',
    response_type: 'code',
    scope: 'openid email https://www.googleapis.com/auth/gmail.send',
    state: 'abc',
  })
})

Deno.test('randomOAuthStateID is 64 hex characters', () => {
  assertMatch(randomOAuthStateID(), /^[0-9a-f]{64}$/)
})

Deno.test('senderPublicOutput never contains OAuth credentials', () => {
  const row = {
    id: 's1',
    name: 'Konex',
    email: 'team@example.com',
    is_default: true,
    needs_reconnect: false,
    created: new Date('2026-12-08T10:00:00Z'),
    gmail_client_id: 'client-id',
    gmail_client_secret: 'client-secret',
    gmail_refresh_token: 'refresh-token',
  }
  assertEquals(senderPublicOutput(row), {
    id: 's1',
    name: 'Konex',
    email: 'team@example.com',
    is_default: true,
    needs_reconnect: false,
    created: '2026-12-08 10:00:00.000Z',
  })
})
