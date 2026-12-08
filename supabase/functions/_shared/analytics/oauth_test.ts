import { assertEquals, assertMatch } from '@std/assert'
import { consentURL, oauthAppFor, oauthConfigured, randomStateKey } from './oauth.ts'

Deno.test('OAuth apps read their env and default the redirect to the function URL', () => {
  Deno.env.set('SUPABASE_URL', 'https://project.supabase.co')
  Deno.env.set('INSTAGRAM_APP_ID', 'ig-app')
  Deno.env.set('INSTAGRAM_APP_SECRET', 'ig-secret')
  Deno.env.delete('INSTAGRAM_REDIRECT_URI')
  Deno.env.set('GMAIL_CLIENT_ID', 'google-app')
  Deno.env.delete('GMAIL_CLIENT_SECRET')
  Deno.env.set('YOUTUBE_REDIRECT_URI', 'https://cb.test/youtube')

  const instagram = oauthAppFor('instagram')
  assertEquals(instagram.redirectURI, 'https://project.supabase.co/functions/v1/api/analytics/instagram/callback')
  assertEquals(oauthConfigured(instagram), true)
  const youtube = oauthAppFor('youtube')
  assertEquals(youtube.redirectURI, 'https://cb.test/youtube')
  assertEquals(oauthConfigured(youtube), false)
  for (const key of ['SUPABASE_URL', 'INSTAGRAM_APP_ID', 'INSTAGRAM_APP_SECRET', 'GMAIL_CLIENT_ID', 'YOUTUBE_REDIRECT_URI']) {
    Deno.env.delete(key)
  }
})

Deno.test('consent URLs carry the scopes and the state', () => {
  const app = { clientID: 'id', clientSecret: 's', redirectURI: 'https://cb.test/x' }
  const instagram = new URL(consentURL('instagram', app, 'st'))
  assertEquals(instagram.origin + instagram.pathname, 'https://www.instagram.com/oauth/authorize')
  assertEquals(Object.fromEntries(instagram.searchParams), {
    client_id: 'id',
    redirect_uri: 'https://cb.test/x',
    response_type: 'code',
    scope: 'instagram_business_basic,instagram_business_manage_insights',
    state: 'st',
  })
  const youtube = new URL(consentURL('youtube', app, 'st'))
  assertEquals(youtube.origin + youtube.pathname, 'https://accounts.google.com/o/oauth2/v2/auth')
  assertEquals(youtube.searchParams.get('scope'), 'https://www.googleapis.com/auth/youtube.readonly')
  assertEquals([youtube.searchParams.get('access_type'), youtube.searchParams.get('prompt')], ['offline', 'consent'])
})

Deno.test('state keys are 64 hex characters', () => {
  assertMatch(randomStateKey(), /^[0-9a-f]{64}$/)
})
