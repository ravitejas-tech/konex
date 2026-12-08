import { assertEquals, assertRejects } from '@std/assert'
import { ExpleeClient, isExpleeNotFound, pathEscape } from './client.ts'

const THREAD = `{"erased":false,"can_reply":true,"latest_intent":"hot_lead","messages":[
 {"id":"m1","type":"sent","from_email":"v@agency.test","to_email":"jane@acme.test","subject":"Modular collections","body_text":"Hi Jane","ts":"2026-10-18T02:47:41Z"},
 {"id":"m2","type":"reply","from_email":"jane@acme.test","to_email":"v@agency.test","subject":"RE: Modular collections","body_text":"Yes, let's talk","intent":"hot_lead","ts":"2026-10-20T12:02:41Z"}
]}`

function fakeExplee(pages: Record<string, string>) {
  const requests: string[] = []
  const fetcher = (input: string, init?: RequestInit) => {
    const url = new URL(input)
    requests.push(url.pathname + url.search)
    if (new Headers(init?.headers).get('X-API-Key') !== 'test-key') return Promise.resolve(new Response('denied', { status: 401 }))
    const body = pages[url.pathname + url.search] ?? pages[url.pathname]
    return Promise.resolve(body === undefined ? new Response('not found', { status: 404 }) : new Response(body))
  }
  return { requests, fetcher }
}

const options = { sanitizeOps: false, sanitizeResources: false }

Deno.test({
  name: 'hot leads follow pagination',
  ...options,
  fn: async () => {
    const { requests, fetcher } = fakeExplee({
      '/public/api/v1/autogtm/hot-leads?limit=200&offset=0':
        '{"leads":[{"person_id":"p1","campaign_id":42,"name":"Jane Doe","email":"Jane@Acme.test"}],"has_more":true,"next_offset":1}',
      '/public/api/v1/autogtm/hot-leads?limit=200&offset=1':
        '{"leads":[{"person_id":"p2","campaign_id":42,"erased":true}],"has_more":false,"next_offset":null}',
    })
    const leads = await new ExpleeClient('https://explee.test/', 'test-key', fetcher).hotLeads()
    assertEquals(leads.map((lead) => [lead.person_id, lead.erased, lead.email]), [['p1', false, 'Jane@Acme.test'], ['p2', true, '']])
    assertEquals(requests.length, 2)
  },
})

Deno.test({
  name: 'threads are parsed with their timestamps',
  ...options,
  fn: async () => {
    const { requests, fetcher } = fakeExplee({ '/public/api/v1/autogtm/campaigns/42/inbox/p1': THREAD })
    const thread = await new ExpleeClient('https://explee.test', 'test-key', fetcher).thread('42', 'p1')
    assertEquals(requests, ['/public/api/v1/autogtm/campaigns/42/inbox/p1'])
    assertEquals(thread.messages.map((message) => [message.id, message.type, message.ts?.toISOString()]), [
      ['m1', 'sent', '2026-10-18T02:47:41.000Z'],
      ['m2', 'reply', '2026-10-20T12:02:41.000Z'],
    ])
  },
})

Deno.test({
  name: 'status errors keep the status and are wrapped with context',
  ...options,
  fn: async () => {
    const { fetcher } = fakeExplee({})
    const client = new ExpleeClient('https://explee.test', 'test-key', fetcher)
    const missing = await assertRejects(() => client.thread('42', 'gone'))
    assertEquals(isExpleeNotFound(missing), true)
    assertEquals((missing as Error).message, 'read thread 42/gone: explee returned HTTP 404: not found')
    const denied = await assertRejects(() => new ExpleeClient('https://explee.test', 'wrong', fetcher).hotLeads())
    assertEquals(isExpleeNotFound(denied), false)
    assertEquals((denied as Error).message, 'list hot leads: explee returned HTTP 401: denied')
  },
})

Deno.test('pathEscape escapes one path segment', () => {
  assertEquals(pathEscape('a b/c'), 'a%20b%2Fc')
  assertEquals(pathEscape("x:y@z!*'()"), "x:y@z%21%2A%27%28%29")
  assertEquals(pathEscape('$&+,;='), '$&+%2C%3B=')
})
