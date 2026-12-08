import { assert, assertEquals, assertFalse, assertRejects } from '@std/assert'
import { InstagramClient, parseInstagramTime } from './instagram.ts'
import { type Fetch, isRateLimited, isReconnectRequired } from './platform.ts'

const BASE = 'https://ig.test'

function fakeFetch(handler: (req: Request, url: URL) => Response | Promise<Response>): Fetch {
  return async (input, init) => {
    const req = new Request(input, init)
    return await handler(req, new URL(req.url))
  }
}

const client = (handler: (req: Request, url: URL) => Response | Promise<Response>) =>
  new InstagramClient({ graphBase: BASE, loginBase: BASE, fetch: fakeFetch(handler) })

const json = (body: string, status = 200) => new Response(body, { status })

Deno.test('the OAuth code is exchanged with a form post, flat or data wrapped', async () => {
  for (const body of ['{"data":[{"access_token":"short"}]}', '{"access_token":"short"}']) {
    const ig = client(async (req, url) => {
      assertEquals([req.method, url.pathname], ['POST', '/oauth/access_token'])
      const form = new URLSearchParams(await req.text())
      assertEquals(
        [form.get('grant_type'), form.get('code'), form.get('client_id'), form.get('client_secret'), form.get('redirect_uri')],
        ['authorization_code', 'c', 'id', 'sec', 'http://cb'],
      )
      return json(body)
    })
    assertEquals(await ig.exchangeCode('c', 'id', 'sec', 'http://cb'), 'short')
  }
})

Deno.test('the long-lived token and its refresh carry their lifetime', async () => {
  const ig = client((_req, url) => {
    const q = url.searchParams
    if (url.pathname === '/access_token') {
      assertEquals([q.get('grant_type'), q.get('client_secret'), q.get('access_token')], ['ig_exchange_token', 'sec', 'short'])
      return json('{"access_token":"long","token_type":"bearer","expires_in":5184000}')
    }
    assertEquals([url.pathname, q.get('grant_type'), q.get('access_token')], ['/refresh_access_token', 'ig_refresh_token', 'old'])
    return json('{"access_token":"new","expires_in":5184000}')
  })
  assertEquals(await ig.longLivedToken('short', 'sec'), { token: 'long', expiresInMs: 5_184_000_000 })
  assertEquals(await ig.refreshToken('old'), { token: 'new', expiresInMs: 5_184_000_000 })
})

Deno.test('the account is read flat or data wrapped', async () => {
  for (const body of ['{"data":[{"user_id":"17","username":"acme"}]}', '{"user_id":"17","username":"acme"}']) {
    const ig = client((_req, url) => {
      assertEquals([url.pathname, url.searchParams.get('fields'), url.searchParams.get('access_token')], [
        '/v26.0/me',
        'user_id,username',
        'tok',
      ])
      return json(body)
    })
    assertEquals(await ig.account('tok'), { userID: '17', username: 'acme' })
  }
})

Deno.test('all media follows paging and keeps missing counts empty', async () => {
  const ig = client((_req, url) => {
    if (url.pathname === '/v26.0/17/media') {
      assertEquals(
        url.searchParams.get('fields'),
        'id,caption,media_type,media_product_type,permalink,thumbnail_url,media_url,timestamp,like_count,comments_count',
      )
      return json(`{"data":[
        {"id":"a","caption":"one","media_type":"VIDEO","media_product_type":"REELS","permalink":"p/a","timestamp":"2026-10-01T10:00:00+0000","like_count":5,"comments_count":2},
        {"id":"b","media_type":"IMAGE","timestamp":"2026-10-02T10:00:00+0000"}
      ],"paging":{"next":"${BASE}/page2"}}`)
    }
    if (url.pathname === '/page2') return json('{"data":[{"id":"c","timestamp":"2026-10-03T10:00:00+0000"}]}')
    return json('', 404)
  })
  const got = await ig.allMedia('17', 'tok')
  assertEquals(got.map((m) => m.id), ['a', 'b', 'c'])
  assertEquals([got[0].likeCount, got[0].commentsCount], [5, 2])
  assertEquals([got[1].likeCount, got[1].commentsCount], [null, null])
  assertEquals(got[0].timestamp?.toISOString(), '2026-10-01T10:00:00.000Z')
  assertEquals([got[0].mediaProductType, got[0].caption, got[0].permalink], ['REELS', 'one', 'p/a'])
})

Deno.test('a failed page fails the whole listing', async () => {
  const ig = client((_req, url) => {
    if (url.pathname === '/page2') return json('{"error":{"message":"boom","code":2}}', 500)
    return json(`{"data":[{"id":"a"}],"paging":{"next":"${BASE}/page2"}}`)
  })
  await assertRejects(() => ig.allMedia('17', 'tok'), Error, 'instagram returned HTTP 500: boom')
})

Deno.test('insights rename saved and skip metrics without values', async () => {
  const ig = client((_req, url) => {
    assertEquals([url.pathname, url.searchParams.get('access_token')], ['/v26.0/m1/insights', 'tok'])
    return json(`{"data":[
      {"name":"reach","values":[{"value":9800}]},
      {"name":"saved","values":[{"value":96}]},
      {"name":"shares","values":[{"value":58}]},
      {"name":"views","values":[{"value":12400}]},
      {"name":"likes","values":[]}
    ]}`)
  })
  assertEquals(await ig.insights('m1', 'tok'), { reach: 9800, saves: 96, shares: 58, views: 12400 })
})

Deno.test('an invalid token requires a reconnect', async () => {
  const ig = client(() => json('{"error":{"message":"Error validating access token","code":190}}', 400))
  const err = await assertRejects(() => ig.allMedia('acct', 'tok'))
  assert(isReconnectRequired(err))
})

Deno.test('rate limit signals are recognised', async () => {
  const cases: [number, string][] = [
    [400, '{"error":{"message":"limit","code":4}}'],
    [400, '{"error":{"code":17}}'],
    [400, '{"error":{"code":32}}'],
    [400, '{"error":{"code":613}}'],
    [429, '{}'],
  ]
  for (const [status, body] of cases) {
    const err = await assertRejects(() => client(() => json(body, status)).insights('m1', 'tok'))
    assert(isRateLimited(err), `${status} ${body}`)
  }
})

Deno.test('transport errors never leak the token or the app secret', async () => {
  const ig = new InstagramClient({
    graphBase: BASE,
    loginBase: BASE,
    fetch: (input) => Promise.reject(new TypeError(`error sending request for url (${String(input)})`)),
  })
  const first = await assertRejects(() => ig.longLivedToken('SHORT-TOKEN', 'APP-SECRET'))
  assertFalse(/SHORT-TOKEN|APP-SECRET/.test(String(first)))
  const second = await assertRejects(() => ig.account('SECRET-TOKEN'))
  assertFalse(String(second).includes('SECRET-TOKEN'))
})

Deno.test('instagram timestamps use a numeric offset', () => {
  assertEquals(parseInstagramTime('2026-10-01T10:00:00+0200')?.toISOString(), '2026-10-01T08:00:00.000Z')
  assertEquals(parseInstagramTime(''), null)
  let failed = false
  try {
    parseInstagramTime('2026-13-01T10:00:00+0000')
  } catch {
    failed = true
  }
  assert(failed)
})
