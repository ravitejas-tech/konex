import { assert, assertEquals, assertFalse } from '@std/assert'
import { InstagramClient } from './instagram.ts'
import type { Metrics } from './mapping.ts'
import { type Fetch, isCanceled, isReconnectRequired } from './platform.ts'
import {
  type AnalyticsConnection,
  type AnalyticsStore,
  analyticsSyncInterval,
  type ConnectionPatch,
  type DatedPost,
  isSyncDue,
  parseGoDuration,
  type StoredPost,
  syncConnections,
  syncInstagram,
  syncMaxAge,
  syncYouTube,
} from './sync.ts'
import { YouTubeClient } from './youtube.ts'

const NOW = Date.UTC(2026, 11, 8, 12)
const HOUR = 60 * 60_000
const DAY = 24 * HOUR
const now = () => NOW

interface MemoryConnection extends AnalyticsConnection {
  last_synced_at: Date | null
  last_sync_error: string
  reconnect_required: boolean
}

interface MemoryPost extends StoredPost {
  platform: string
  account_id: string
  title: string
  writes: number
}

class MemoryStore implements AnalyticsStore {
  conns: MemoryConnection[] = []
  posts: MemoryPost[] = []
  private next = 0

  addConnection(fields: Partial<MemoryConnection> & { platform: string }): MemoryConnection {
    const conn: MemoryConnection = {
      id: `c${++this.next}`,
      account_id: '',
      uploads_playlist_id: '',
      access_token: '',
      refresh_token: '',
      token_expires_at: null,
      last_synced_at: null,
      last_sync_error: '',
      reconnect_required: false,
      ...fields,
    }
    this.conns.push(conn)
    return conn
  }

  addPost(platform: string, account: string, externalID: string, extra: Partial<MemoryPost> = {}): MemoryPost {
    const post: MemoryPost = {
      id: `p${++this.next}`,
      platform,
      account_id: account,
      external_id: externalID,
      posted_at: new Date(Date.UTC(2026, 8, 1)),
      metrics: null,
      insights_synced_at: null,
      title: '',
      writes: 0,
      ...extra,
    }
    this.posts.push(post)
    return post
  }

  find(platform: string, externalID: string) {
    return this.posts.find((p) => p.platform === platform && p.external_id === externalID)
  }

  listConnections() {
    return Promise.resolve(this.conns.filter((c) => c.account_id !== '').sort((a, b) => a.platform.localeCompare(b.platform)))
  }

  updateConnection(id: string, patch: ConnectionPatch) {
    Object.assign(this.conns.find((c) => c.id === id)!, patch)
    return Promise.resolve()
  }

  postMetrics(platform: string, externalID: string) {
    return Promise.resolve(this.find(platform, externalID)?.metrics ?? null)
  }

  upsertPost(accountID: string, post: DatedPost, metrics: Metrics) {
    const stored = this.find(post.platform, post.externalID) ?? this.addPost(post.platform, accountID, post.externalID)
    Object.assign(stored, { account_id: accountID, posted_at: post.postedAt, metrics, title: post.title, writes: stored.writes + 1 })
    return Promise.resolve()
  }

  listPosts(platform: string, accountID: string) {
    const rank = (p: MemoryPost) => p.insights_synced_at?.getTime() ?? Number.NEGATIVE_INFINITY
    return Promise.resolve(
      this.posts.filter((p) => p.platform === platform && p.account_id === accountID).sort((a, b) => rank(a) - rank(b)),
    )
  }

  deletePostsExcept(platform: string, accountID: string, keep: string[]) {
    const before = this.posts.length
    this.posts = this.posts.filter((p) => p.platform !== platform || p.account_id !== accountID || keep.includes(p.external_id))
    return Promise.resolve(before - this.posts.length)
  }

  saveInsights(id: string, metrics: Metrics | null, at: Date) {
    const post = this.posts.find((p) => p.id === id)!
    if (metrics) post.metrics = metrics
    post.insights_synced_at = at
    post.writes++
    return Promise.resolve()
  }
}

const json = (body: string, status = 200) => new Response(body, { status })

function fetcher(handler: (url: URL, req: Request) => Response | Promise<Response>): Fetch {
  return async (input, init) => {
    const req = new Request(input, init)
    return await handler(new URL(req.url), req)
  }
}

const igMedia = (id: string, caption: string, likes: number, timestamp = '2026-10-01T10:00:00+0000') =>
  `{"id":"${id}","caption":"${caption}","media_type":"IMAGE","permalink":"https://ig/p","timestamp":"${timestamp}","like_count":${likes},"comments_count":2}`

function igClient(media: string, insights?: (url: URL) => Response, extra?: (url: URL) => Response | null, signal?: AbortSignal) {
  return new InstagramClient({
    graphBase: 'https://ig.test',
    loginBase: 'https://ig.test',
    signal,
    fetch: fetcher((url) => {
      const handled = extra?.(url)
      if (handled) return handled
      if (url.pathname === '/v26.0/acct/media') return json(`{"data":[${media}]}`)
      if (url.pathname.endsWith('/insights') && insights) return insights(url)
      throw new Error(`unexpected request ${url.pathname}`)
    }),
  })
}

function ytClient(handler?: (url: URL) => Response) {
  return new YouTubeClient({
    apiBase: 'https://yt.test',
    tokenURL: 'https://yt.test/token',
    fetch: fetcher((url) => {
      if (handler) return handler(url)
      switch (url.pathname) {
        case '/token':
          return json('{"access_token":"AT"}')
        case '/playlistItems':
          return json(
            '{"items":[{"contentDetails":{"videoId":"v1"}},{"contentDetails":{"videoId":"v2"}},{"contentDetails":{"videoId":"v3"}},{"contentDetails":{"videoId":""}}]}',
          )
        case '/videos': {
          const ids = url.searchParams.get('id') ?? ''
          assertFalse(ids.includes(',,') || ids.endsWith(','), `empty video id sent: ${ids}`)
          return json(`{"items":[
            {"id":"v1","snippet":{"title":"Public","publishedAt":"2026-10-01T10:00:00Z","liveBroadcastContent":"none"},"statistics":{"viewCount":"10","likeCount":"3"},"contentDetails":{"duration":"PT10M"},"status":{"privacyStatus":"public"}},
            {"id":"v2","snippet":{"title":"Unlisted","publishedAt":"2026-10-01T10:00:00Z","liveBroadcastContent":"none"},"statistics":{},"contentDetails":{"duration":"PT10M"},"status":{"privacyStatus":"unlisted"}},
            {"id":"v3","snippet":{"title":"Soon","publishedAt":"2026-10-01T10:00:00Z","liveBroadcastContent":"upcoming"},"statistics":{},"contentDetails":{"duration":"P0D"},"status":{"privacyStatus":"public"}}
          ]}`)
        }
      }
      throw new Error(`unexpected request ${url.pathname}`)
    }),
  })
}

const igConnection = (store: MemoryStore, expiresIn = 30 * DAY) =>
  store.addConnection({ platform: 'instagram', account_id: 'acct', access_token: 'TOKEN', token_expires_at: new Date(NOW + expiresIn) })

const ytConnection = (store: MemoryStore) =>
  store.addConnection({ platform: 'youtube', account_id: 'chan', refresh_token: 'RT', uploads_playlist_id: 'UU' })

const rateLimited = () => json('{}', 429)

Deno.test('instagram upserts the listing and keeps stored insights', async () => {
  const store = new MemoryStore()
  const conn = igConnection(store)
  store.addPost('instagram', 'acct', 'm1', { metrics: { views: 100, reach: 90, likes: 1 } })
  const { result, error } = await syncInstagram(store, igClient(igMedia('m1', 'Hello', 5), rateLimited), conn, { now })
  assertEquals(error, null)
  assertEquals([result.insights_pending, result.upserted, result.platform], [true, 1, 'instagram'])
  assertEquals(store.find('instagram', 'm1')!.metrics, { views: 100, reach: 90, likes: 5, comments: 2 })
})

Deno.test('a rate limit stops insights without a sync error', async () => {
  const store = new MemoryStore()
  const conn = igConnection(store)
  conn.last_sync_error = 'old error'
  let calls = 0
  const client = igClient(igMedia('m1', 'a', 1) + ',' + igMedia('m2', 'b', 1), () => {
    calls++
    return rateLimited()
  })
  const { result, error } = await syncInstagram(store, client, conn, { now })
  assertEquals(error, null)
  assertEquals([calls, result.insights_pending, result.error], [1, true, ''])
  assertEquals(conn.last_sync_error, '')
  assertEquals(conn.last_synced_at?.getTime(), NOW)
})

Deno.test('a failed token refresh needs a reconnect only once the token expired', async () => {
  for (const { expiresIn, wantReconnect } of [{ expiresIn: -HOUR, wantReconnect: true }, { expiresIn: 3 * DAY, wantReconnect: false }]) {
    const store = new MemoryStore()
    const conn = igConnection(store, expiresIn)
    let listed = false
    const client = igClient(igMedia('m1', 'Hello', 5), () => json('{"data":[]}'), (url) => {
      if (url.pathname === '/refresh_access_token') return json('', 500)
      if (url.pathname === '/v26.0/acct/media') listed = true
      return null
    })
    const { error } = await syncInstagram(store, client, conn, { now })
    assertEquals(conn.reconnect_required, wantReconnect)
    assert(conn.last_sync_error !== '')
    if (wantReconnect) {
      assert(isReconnectRequired(error))
      assertFalse(listed)
    } else {
      assertEquals(error, null)
      assert(store.find('instagram', 'm1'), 'the sync must go on with the current token')
    }
  }
})

Deno.test('a long error is cut to 2000 characters', async () => {
  const store = new MemoryStore()
  const conn = igConnection(store)
  const client = new InstagramClient({
    graphBase: 'https://ig.test',
    fetch: () => Promise.resolve(json(`{"error":{"message":"${'x'.repeat(3000)}"}}`, 500)),
  })
  const { error } = await syncInstagram(store, client, conn, { now })
  assert(error)
  assertEquals(Array.from(conn.last_sync_error).length, 2000)
})

Deno.test('insights are fetched least recently fetched first', async () => {
  const store = new MemoryStore()
  const conn = igConnection(store)
  store.addPost('instagram', 'acct', 'recent', { insights_synced_at: new Date(NOW - DAY) })
  store.addPost('instagram', 'acct', 'old', { insights_synced_at: new Date(NOW - 2 * DAY) })
  store.addPost('instagram', 'acct', 'never')
  const order: string[] = []
  const media = [igMedia('recent', 'a', 1), igMedia('old', 'b', 1), igMedia('never', 'c', 1)].join(',')
  const client = igClient(media, (url) => {
    order.push(url.pathname.split('/')[2])
    return json('{"data":[{"name":"reach","values":[{"value":7}]}]}')
  })
  const { result } = await syncInstagram(store, client, conn, { now })
  assertEquals(order, ['never', 'old', 'recent'])
  assertEquals([result.insights_fetched, result.insights_pending], [3, false])
  const never = store.find('instagram', 'never')!
  assertEquals(never.insights_synced_at?.getTime(), NOW)
  assertEquals((never.metrics as Metrics).reach, 7)
})

Deno.test('posts gone from the listing are deleted, other platforms stay', async () => {
  const store = new MemoryStore()
  const conn = igConnection(store)
  store.addPost('instagram', 'acct', 'gone')
  store.addPost('youtube', 'acct', 'other-platform')
  const { result } = await syncInstagram(store, igClient(igMedia('m1', 'Hello', 5), () => json('{"data":[]}')), conn, { now })
  assertEquals(result.deleted, 1)
  assertEquals(store.find('instagram', 'gone'), undefined)
  assert(store.find('youtube', 'other-platform'))
})

Deno.test('a partial listing writes nothing', async () => {
  const store = new MemoryStore()
  const conn = igConnection(store)
  const old = store.addPost('instagram', 'acct', 'old', { metrics: { likes: 1 } })
  const client = new InstagramClient({
    graphBase: 'https://ig.test',
    fetch: fetcher((url) => {
      if (url.searchParams.get('page') === '2') return json('', 500)
      return json(
        `{"data":[${igMedia('m1', 'New', 5)},${igMedia('old', 'Old', 9)}],"paging":{"next":"https://ig.test/v26.0/acct/media?page=2"}}`,
      )
    }),
  })
  const { error } = await syncInstagram(store, client, conn, { now })
  assert(error)
  assertEquals(store.find('instagram', 'm1'), undefined)
  assertEquals([old.metrics, old.writes], [{ likes: 1 }, 0])
  assert(conn.last_sync_error !== '')
})

Deno.test('a post without a caption is still listed', async () => {
  const store = new MemoryStore()
  const conn = igConnection(store)
  await syncInstagram(store, igClient(igMedia('m1', '', 5), () => json('{"data":[]}')), conn, { now })
  assertEquals(store.find('instagram', 'm1')?.title, '')
})

Deno.test('the token is refreshed within a week of expiry', async () => {
  for (const { expiresIn, wantRefresh } of [{ expiresIn: 3 * DAY, wantRefresh: true }, { expiresIn: 30 * DAY, wantRefresh: false }]) {
    const store = new MemoryStore()
    const conn = igConnection(store, expiresIn)
    let refreshes = 0
    const client = igClient('', undefined, (url) => {
      if (url.pathname !== '/refresh_access_token') return null
      refreshes++
      return json('{"access_token":"NEW","expires_in":5184000}')
    })
    const { error } = await syncInstagram(store, client, conn, { now })
    assertEquals(error, null)
    if (!wantRefresh) {
      assertEquals([refreshes, conn.access_token], [0, 'TOKEN'])
      continue
    }
    assertEquals([refreshes, conn.access_token], [1, 'NEW'])
    assertEquals(conn.token_expires_at?.getTime(), NOW + 5_184_000_000)
  }
})

Deno.test('youtube keeps public finished uploads and deletes the rest', async () => {
  const store = new MemoryStore()
  const conn = ytConnection(store)
  store.addPost('youtube', 'chan', 'gone')
  const { result, error } = await syncYouTube(store, ytClient(), conn, 'id', 'secret', { now })
  assertEquals(error, null)
  assertEquals([result.upserted, result.deleted], [1, 1])
  assertEquals(store.posts.map((p) => p.external_id), ['v1'])
  assertEquals(store.posts[0].metrics, { views: 10, likes: 3 })
})

Deno.test('youtube invalid_grant needs a reconnect and leaves posts alone', async () => {
  const store = new MemoryStore()
  const conn = ytConnection(store)
  const old = store.addPost('youtube', 'chan', 'old')
  const { error } = await syncYouTube(store, ytClient(() => json('{"error":"invalid_grant"}', 400)), conn, 'id', 'secret', { now })
  assert(isReconnectRequired(error))
  assert(conn.reconnect_required)
  assertEquals(old.writes, 0)
})

Deno.test('one platform failing does not stop the other', async () => {
  const store = new MemoryStore()
  igConnection(store)
  ytConnection(store)
  const failing = new InstagramClient({ graphBase: 'https://ig.test', fetch: () => Promise.resolve(json('', 500)) })
  const results = await syncConnections(store, { instagram: failing, youtube: ytClient(), googleClientID: 'id', googleClientSecret: 's' }, {
    now,
  })
  assertEquals(results.length, 2)
  for (const r of results) assertEquals(r.platform === 'instagram', r.error !== '')
  assert(store.find('youtube', 'v1'))
})

Deno.test('a stopped run leaves the platforms it has not reached untouched', async () => {
  const store = new MemoryStore()
  igConnection(store)
  const yt = ytConnection(store)
  const controller = new AbortController()
  const instagram = igClient('', undefined, () => {
    controller.abort()
    throw new Error('aborted')
  }, controller.signal)
  const results = await syncConnections(store, { instagram, youtube: ytClient(), googleClientID: 'id', googleClientSecret: 's' }, {
    now,
    signal: controller.signal,
  })
  assertEquals(results.map((r) => r.platform), ['instagram'])
  assertEquals([yt.last_sync_error, yt.last_synced_at], ['', null])
})

Deno.test('failed insights calls rotate the post to the back without writing metrics', async () => {
  for (const failAll of [false, true]) {
    const store = new MemoryStore()
    const conn = igConnection(store)
    const client = igClient(igMedia('bad', 'a', 1) + ',' + igMedia('good', 'b', 1), (url) => {
      if (failAll || url.pathname.includes('/bad/')) return json('{"error":{"message":"unsupported","code":100}}', 400)
      return json('{"data":[{"name":"reach","values":[{"value":7}]}]}')
    })
    const { result, error } = await syncInstagram(store, client, conn, { now })
    assertEquals(error, null)
    assertEquals(result.error !== '', failAll)
    const bad = store.find('instagram', 'bad')!
    assertEquals(bad.insights_synced_at?.getTime(), NOW)
    assertFalse('reach' in (bad.metrics as Metrics))
  }
})

Deno.test('a rejected token during insights stops the queue', async () => {
  const store = new MemoryStore()
  const conn = igConnection(store)
  let calls = 0
  const client = igClient(igMedia('m1', 'a', 1) + ',' + igMedia('m2', 'b', 1), () => {
    calls++
    return json('{"error":{"message":"Session has been invalidated","code":190}}', 400)
  })
  const { error } = await syncInstagram(store, client, conn, { now })
  assert(isReconnectRequired(error))
  assertEquals(calls, 1)
  assert(conn.reconnect_required)
  for (const id of ['m1', 'm2']) assertEquals(store.find('instagram', id)!.insights_synced_at, null)
})

Deno.test('recent posts refresh their insights first', async () => {
  const store = new MemoryStore()
  const conn = igConnection(store)
  const recentAt = new Date(NOW - 2 * DAY).toISOString().replace(/\.\d+Z$/, '+0000')
  store.addPost('instagram', 'acct', 'new', { insights_synced_at: new Date(NOW - HOUR) })
  const fetched: string[] = []
  const client = igClient(igMedia('old', 'a', 1) + ',' + igMedia('new', 'b', 1, recentAt), (url) => {
    if (fetched.length === 1) return rateLimited()
    fetched.push(url.pathname.split('/')[2])
    return json('{"data":[{"name":"reach","values":[{"value":5}]}]}')
  })
  await syncInstagram(store, client, conn, { now })
  assertEquals(fetched, ['new'])
})

Deno.test('a stop after a good insights call leaves the connection status alone', async () => {
  const store = new MemoryStore()
  const conn = igConnection(store)
  conn.last_sync_error = 'previous error'
  const controller = new AbortController()
  let calls = 0
  const client = igClient(
    igMedia('m1', 'a', 1) + ',' + igMedia('m2', 'b', 1),
    () => {
      calls++
      controller.abort()
      return json('{"data":[{"name":"reach","values":[{"value":5}]}]}')
    },
    undefined,
    controller.signal,
  )
  const { error } = await syncInstagram(store, client, conn, { now, signal: controller.signal })
  assert(isCanceled(error))
  assertEquals(calls, 1)
  assertEquals([conn.last_sync_error, conn.reconnect_required], ['previous error', false])
})

Deno.test('insights stop at the run deadline and report pending', async () => {
  const store = new MemoryStore()
  const conn = igConnection(store)
  let calls = 0
  const client = igClient(igMedia('m1', 'a', 1), () => {
    calls++
    return json('{"data":[]}')
  })
  const { result, error } = await syncInstagram(store, client, conn, { now, insightsDeadline: NOW - 1 })
  assertEquals(error, null)
  assertEquals([calls, result.insights_pending], [0, true])
  assertEquals(conn.last_synced_at?.getTime(), NOW)
})

Deno.test('ANALYTICS_SYNC_INTERVAL keeps Go duration semantics', () => {
  assertEquals(analyticsSyncInterval(''), DAY)
  assertEquals(analyticsSyncInterval('0'), 0)
  assertEquals(analyticsSyncInterval('6h'), 6 * HOUR)
  assertEquals(analyticsSyncInterval('junk'), DAY)
  assertEquals(parseGoDuration('1h30m'), 90 * 60_000)
  assertEquals(parseGoDuration('1.5h'), 90 * 60_000)
  assertEquals(parseGoDuration('-1h'), -HOUR)
  assertEquals(parseGoDuration('24'), null)
})

Deno.test('a sync is due once the newest working sync is older than the interval minus one hourly check', () => {
  assertEquals(syncMaxAge(DAY), 23 * HOUR)
  assertEquals(syncMaxAge(30 * 60_000), 0)
  assertFalse(isSyncDue(undefined, HOUR, NOW), 'no connections: nothing is due')
  assert(isSyncDue({ last_synced_at: null }, HOUR, NOW), 'a connection that never synced is due')
  assertFalse(isSyncDue({ last_synced_at: new Date(NOW - 30 * 60_000) }, HOUR, NOW))
  assert(isSyncDue({ last_synced_at: new Date(NOW - 30 * 60_000) }, 10 * 60_000, NOW))
})
