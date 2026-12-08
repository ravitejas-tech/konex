import { assert, assertEquals, assertFalse, assertRejects } from '@std/assert'
import { type Fetch, isNoYouTubeChannel, isReconnectRequired } from './platform.ts'
import { YouTubeClient } from './youtube.ts'

const BASE = 'https://yt.test'

function fakeFetch(handler: (req: Request, url: URL) => Response | Promise<Response>): Fetch {
  return async (input, init) => {
    const req = new Request(input, init)
    return await handler(req, new URL(req.url))
  }
}

const client = (handler: (req: Request, url: URL) => Response | Promise<Response>) =>
  new YouTubeClient({ apiBase: BASE, tokenURL: `${BASE}/token`, fetch: fakeFetch(handler) })

Deno.test('the refresh token is traded for an access token; invalid_grant needs a reconnect', async () => {
  let status = 200
  let body = '{"access_token":"AT"}'
  const yt = client(async (req) => {
    const form = new URLSearchParams(await req.text())
    assertEquals([req.method, form.get('grant_type'), form.get('refresh_token')], ['POST', 'refresh_token', 'RT'])
    return new Response(body, { status })
  })
  assertEquals(await yt.accessToken('id', 'secret', 'RT'), 'AT')
  status = 400
  body = '{"error":"invalid_grant"}'
  assert(isReconnectRequired(await assertRejects(() => yt.accessToken('id', 'secret', 'RT'))))
})

Deno.test('the OAuth code needs both tokens back', async () => {
  let body = '{"access_token":"AT","refresh_token":"RT"}'
  const yt = client(async (req) => {
    const form = new URLSearchParams(await req.text())
    assertEquals([form.get('grant_type'), form.get('code'), form.get('redirect_uri')], ['authorization_code', 'CODE', 'http://cb'])
    return new Response(body)
  })
  assertEquals(await yt.exchangeCode('CODE', 'id', 'secret', 'http://cb'), { accessToken: 'AT', refreshToken: 'RT' })
  body = '{"access_token":"AT","refresh_token":""}'
  await assertRejects(() => yt.exchangeCode('CODE', 'id', 'secret', 'http://cb'))
})

Deno.test('the channel is read from the mine query', async () => {
  let body = '{"items":[{"id":"UC1","snippet":{"title":"My Channel"},"contentDetails":{"relatedPlaylists":{"uploads":"UU1"}}}]}'
  const yt = client((req, url) => {
    assertEquals([url.pathname, url.searchParams.get('part'), url.searchParams.get('mine')], [
      '/channels',
      'snippet,contentDetails',
      'true',
    ])
    assertEquals(req.headers.get('Authorization'), 'Bearer AT')
    return new Response(body)
  })
  assertEquals(await yt.channel('AT'), { id: 'UC1', title: 'My Channel', uploadsPlaylistID: 'UU1' })
  body = '{"items":[]}'
  assert(isNoYouTubeChannel(await assertRejects(() => yt.channel('AT'))))
})

Deno.test('upload ids follow the page token', async () => {
  const yt = client((_req, url) => {
    const q = url.searchParams
    assertEquals([url.pathname, q.get('playlistId'), q.get('maxResults'), q.get('part')], ['/playlistItems', 'UU1', '50', 'contentDetails'])
    if (!q.get('pageToken')) {
      return new Response('{"items":[{"contentDetails":{"videoId":"a"}},{"contentDetails":{"videoId":"b"}}],"nextPageToken":"P2"}')
    }
    return new Response('{"items":[{"contentDetails":{"videoId":"c"}}]}')
  })
  assertEquals(await yt.allUploadIDs('AT', 'UU1'), ['a', 'b', 'c'])
})

Deno.test('videos load in batches of 50', async () => {
  const sizes: number[] = []
  const yt = client((_req, url) => {
    assertEquals([url.pathname, url.searchParams.get('part')], ['/videos', 'snippet,statistics,contentDetails,status'])
    const ids = (url.searchParams.get('id') ?? '').split(',')
    sizes.push(ids.length)
    const items = ids.map((id) =>
      `{"id":${
        JSON.stringify(id)
      },"snippet":{"title":"T","description":"D","publishedAt":"2024-01-02T03:04:05Z","liveBroadcastContent":"none","thumbnails":{"default":{"url":"d"},"high":{"url":"h"}}},"statistics":{"viewCount":"123","commentCount":"4"},"contentDetails":{"duration":"PT1M"},"status":{"privacyStatus":"public"}}`
    )
    return new Response(`{"items":[${items.join(',')}]}`)
  })
  const videos = await yt.videos('AT', Array.from({ length: 120 }, (_, i) => `v${i}`))
  assertEquals(sizes, [50, 50, 20])
  assertEquals(videos.length, 120)
  const v = videos[0]
  assertEquals([v.viewCount, v.commentCount, v.likeCount], [123, 4, null])
  assertEquals([v.thumbnailURL, v.duration, v.privacyStatus, v.publishedAt, v.liveBroadcastContent], [
    'h',
    'PT1M',
    'public',
    '2024-01-02T03:04:05Z',
    'none',
  ])
})

Deno.test('transport errors never leak secrets', async () => {
  const yt = new YouTubeClient({
    apiBase: BASE,
    tokenURL: `${BASE}/token`,
    fetch: async (input, init) => {
      const body = init?.body ? await new Response(init.body).text() : ''
      throw new TypeError(`error sending request for url (${String(input)}) ${body}`)
    },
  })
  const errors = [
    await assertRejects(() => yt.channel('SECRET-TOKEN')),
    await assertRejects(() => yt.accessToken('id', 'SECRET-CLIENT', 'SECRET-REFRESH')),
    await assertRejects(() => yt.exchangeCode('SECRET-CODE', 'id', 'SECRET-CLIENT', 'http://cb')),
  ]
  for (const err of errors) assertFalse(/SECRET|yt\.test/.test(String(err)), String(err))
})

Deno.test('401 from the Data API needs a reconnect', async () => {
  const yt = client(() => new Response(null, { status: 401 }))
  assert(isReconnectRequired(await assertRejects(() => yt.channel('AT'))))
})
