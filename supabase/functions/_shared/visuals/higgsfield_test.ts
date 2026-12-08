import { assert, assertEquals, assertRejects, assertStringIncludes } from '@std/assert'
import {
  type Fetch,
  findHiggsfieldPrice,
  HiggsfieldClient,
  higgsfieldCredential,
  higgsfieldErrorDetail,
  limitedOutput,
  mediaContentType,
  outputExtension,
  sniffContentType,
  tokenPricedCeiling,
} from './higgsfield.ts'

const BASE = 'https://hf.test'

const tinyPNG = new Uint8Array([
  0x89,
  0x50,
  0x4e,
  0x47,
  0x0d,
  0x0a,
  0x1a,
  0x0a,
  0x00,
  0x00,
  0x00,
  0x0d,
  0x49,
  0x48,
  0x44,
  0x52,
  0x00,
  0x00,
  0x00,
  0x01,
  0x00,
  0x00,
  0x00,
  0x01,
  0x08,
  0x06,
  0x00,
  0x00,
  0x00,
  0x1f,
  0x15,
  0xc4,
  0x89,
  0x00,
  0x00,
  0x00,
  0x0d,
  0x49,
  0x44,
  0x41,
  0x54,
  0x78,
  0x9c,
  0x63,
  0xf8,
  0xff,
  0xff,
  0x3f,
  0x00,
  0x05,
  0xfe,
  0x02,
  0xfe,
  0xa7,
  0x35,
  0x81,
  0x84,
  0x00,
  0x00,
  0x00,
  0x00,
  0x49,
  0x45,
  0x4e,
  0x44,
  0xae,
  0x42,
  0x60,
  0x82,
])

const tinyMP4 = new Uint8Array([
  ...new TextEncoder().encode('\x00\x00\x00\x18ftypmp42\x00\x00\x00\x00mp42isom'),
  ...new Uint8Array(64),
])

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

function fakeHiggsfield(final = 'completed') {
  const seen = { polls: 0, submits: 0, deletes: 0, idempotencyKey: '', uploadAuthorization: 'unset', uploadTagging: '' }
  const fetcher: Fetch = (input, init) => Promise.resolve(route(new Request(input, init)))
  const route = (req: Request): Response => {
    const path = new URL(req.url).pathname
    if (path !== '/upload' && !path.startsWith('/out') && req.headers.get('Authorization') !== 'Key id:secret') {
      return json({ detail: 'Invalid credentials' }, 401)
    }
    if (path === '/files/generate-upload-url') {
      return json({
        upload_url: `${BASE}/upload`,
        public_url: `${BASE}/public/ref.png`,
        upload_headers: { 'Content-Type': 'image/png', 'x-amz-tagging': 't=1' },
      })
    }
    if (path === '/upload') {
      seen.uploadAuthorization = req.headers.get('Authorization') ?? ''
      seen.uploadTagging = req.headers.get('x-amz-tagging') ?? ''
      return new Response(null, { status: 200 })
    }
    if (path.startsWith('/estimate/')) return json({ usd: '0.05' })
    if (req.method === 'POST' && path === '/marketing-studio/image/flare') {
      seen.submits++
      seen.idempotencyKey = req.headers.get('Idempotency-Key') ?? ''
      return json({ status: 'queued', request_id: 'req-1' })
    }
    if (path === '/requests/req-1/status') {
      seen.polls++
      if (seen.polls < 2) return json({ status: 'in_progress' })
      return json({ status: final, images: [{ url: `${BASE}/out.png` }], video: { url: `${BASE}/out.mp4` } })
    }
    if (path === '/requests/req-1/cancel') return json({}, 202)
    if (req.method === 'DELETE' && path === '/requests/req-1') {
      seen.deletes++
      return json({})
    }
    if (path === '/out.png') return new Response(tinyPNG)
    if (path === '/out.mp4') return new Response(tinyMP4)
    return new Response('not found', { status: 404 })
  }
  return { seen, client: new HiggsfieldClient('id:secret', BASE, fetcher), fetcher }
}

async function readAll(stream: ReadableStream<Uint8Array>): Promise<Uint8Array> {
  return new Uint8Array(await new Response(stream).arrayBuffer())
}

Deno.test('credentials come from the combined key or the id and secret pair', () => {
  for (const key of ['HIGGSFIELD_API_KEY', 'HIGGSFIELD_API_KEY_ID', 'HIGGSFIELD_API_KEY_SECRET']) Deno.env.delete(key)
  let failed = false
  try {
    higgsfieldCredential()
  } catch {
    failed = true
  }
  assert(failed, 'missing credentials must be an error')
  Deno.env.set('HIGGSFIELD_API_KEY', ' id:secret ')
  assertEquals(new HiggsfieldClient(higgsfieldCredential()).auth, 'Key id:secret')
  Deno.env.delete('HIGGSFIELD_API_KEY')
  Deno.env.set('HIGGSFIELD_API_KEY_ID', 'id')
  Deno.env.set('HIGGSFIELD_API_KEY_SECRET', 'secret')
  assertEquals(new HiggsfieldClient(higgsfieldCredential()).auth, 'Key id:secret')
  Deno.env.delete('HIGGSFIELD_API_KEY_ID')
  Deno.env.delete('HIGGSFIELD_API_KEY_SECRET')
})

Deno.test('client round trip: upload, price, submit, status, cancel, delete', async () => {
  const { client, seen } = fakeHiggsfield('completed')
  const ref = await client.uploadReference(new Blob([tinyPNG]), 'image/png')
  assert(ref.endsWith('/public/ref.png'))
  assertEquals(seen.uploadAuthorization, '', 'the presigned upload must never carry our credentials')
  assertEquals(seen.uploadTagging, 't=1')

  assertEquals(await client.estimate('/marketing-studio/image/flare', { prompt: 'a kiosk' }), 0.05)
  assertEquals(await client.submit('/marketing-studio/image/flare', { prompt: 'a kiosk' }, 'key'), 'req-1')
  assertEquals(seen.idempotencyKey, 'key')

  assertEquals((await client.status('req-1')).status, 'in_progress')
  const result = await client.status('req-1')
  assertEquals(result.status, 'completed')
  assertEquals(result.images.length, 1)
  await client.cancel('req-1')
  await client.deleteRequest('req-1')
  assertEquals(seen.deletes, 1)
})

Deno.test('outputs are downloaded over https within the size limit', async () => {
  const { client } = fakeHiggsfield()
  const image = await client.openOutput(`${BASE}/out.png`, 30 << 20)
  assertEquals(image.contentType, 'image/png')
  assertEquals((await readAll(image.stream)).length, tinyPNG.length)
  const video = await client.openOutput(`${BASE}/out.mp4`, 300 << 20)
  assertEquals(video.contentType, 'video/mp4')

  await assertRejects(() => client.openOutput('http://insecure.example/x.png', 30 << 20), Error, 'invalid output URL')
  await assertRejects(() => client.openOutput(`${BASE}/out.png`, 10), Error, 'too large')
})

Deno.test('a stream that grows past the limit errors and reports why', async () => {
  const chunks = [new Uint8Array(600), new Uint8Array(600)]
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      const next = chunks.shift()
      if (next) controller.enqueue(next)
      else controller.close()
    },
  })
  const output = await limitedOutput(body, 1_000)
  await assertRejects(() => readAll(output.stream))
  assertStringIncludes(output.failure() ?? '', 'too large')
})

Deno.test('auth errors surface the Higgsfield detail', async () => {
  const { fetcher } = fakeHiggsfield()
  const bad = new HiggsfieldClient('wrong:key', BASE, fetcher)
  await assertRejects(() => bad.estimate('/marketing-studio/image/flare', {}), Error, 'Invalid credentials')
})

Deno.test('a redirect is never followed with our credentials', async () => {
  let followed = false
  const fetcher: Fetch = (input, init) => {
    const req = new Request(input, init)
    if (new URL(req.url).host !== 'hf.test') followed = true
    assertEquals(init?.redirect, 'manual')
    return Promise.resolve(new Response(null, { status: 302, headers: { Location: 'https://elsewhere.test/' } }))
  }
  await assertRejects(() => new HiggsfieldClient('id:secret', BASE, fetcher).cancel('req-1'), Error, 'HTTP 302')
  assert(!followed)
})

Deno.test('error details read string and list forms', () => {
  assertEquals(higgsfieldErrorDetail('{"detail":[{"msg":"a"},{"msg":"b"}]}'), 'a; b')
  assertEquals(higgsfieldErrorDetail('{"detail":"nope"}'), 'nope')
  assertEquals(higgsfieldErrorDetail('<html>'), 'no details')
  assertEquals(higgsfieldErrorDetail('{}'), 'no details')
})

Deno.test('prices are found in several shapes, never from credits', () => {
  assertEquals(findHiggsfieldPrice({ usd: 0.1 }), 0.1)
  assertEquals(findHiggsfieldPrice({ price: '$0.25' }), 0.25)
  assertEquals(findHiggsfieldPrice({ data: { cost_usd: '0.3' } }), 0.3)
  assertEquals(findHiggsfieldPrice({ credits: 12 }), null)
  assertEquals(findHiggsfieldPrice({ a: { b: { c: { usd: 1 } } } }), null)
  assertEquals(findHiggsfieldPrice({ usd: -1 }), null)
})

Deno.test('token-priced estimates use the configured ceiling', async () => {
  Deno.env.delete('HIGGSFIELD_TOKEN_PRICED_ESTIMATE_USD')
  assertEquals(tokenPricedCeiling(), 0.35)
  Deno.env.set('HIGGSFIELD_TOKEN_PRICED_ESTIMATE_USD', '0.5')
  const fetcher: Fetch = () => Promise.resolve(json({ type: 'description', text: 'billed by tokens' }))
  assertEquals(await new HiggsfieldClient('k', BASE, fetcher).estimate('/x', {}), 0.5)
  Deno.env.delete('HIGGSFIELD_TOKEN_PRICED_ESTIMATE_USD')
  const noPrice: Fetch = () => Promise.resolve(json({ status: 'ok' }))
  await assertRejects(() => new HiggsfieldClient('k', BASE, noPrice).estimate('/x', {}), Error, 'returned no price')
})

Deno.test('submit refuses request ids that could change the URL path', async () => {
  const fetcher: Fetch = () => Promise.resolve(json({ request_id: '../x' }))
  await assertRejects(() => new HiggsfieldClient('k', BASE, fetcher).submit('/x', {}, 'k'), Error, 'did not return a request id')
})

Deno.test('content sniffing and extensions', () => {
  assertEquals(sniffContentType(tinyPNG), 'image/png')
  assertEquals(sniffContentType(tinyMP4), 'video/mp4')
  assertEquals(sniffContentType(new Uint8Array([0xff, 0xd8, 0xff, 0xe0])), 'image/jpeg')
  assertEquals(sniffContentType(new TextEncoder().encode('RIFF\x00\x00\x00\x00WEBPVP8 ')), 'image/webp')
  assertEquals(sniffContentType(new Uint8Array([1, 2, 3])), 'application/octet-stream')
  assertEquals(outputExtension('image/jpeg'), '.jpg')
  assertEquals(outputExtension('video/webm'), '.mp4')
  assertEquals(outputExtension('application/octet-stream'), '.png')
  assertEquals(mediaContentType('clip.MP4'), 'video/mp4')
  assertEquals(mediaContentType('photo.jpeg'), 'image/jpeg')
  assertEquals(mediaContentType('photo.webp'), 'image/webp')
})
