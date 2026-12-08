import { env } from '../env.ts'

export const HIGGSFIELD_BASE_URL = 'https://api.higgsfield.ai'

const REQUEST_TIMEOUT_MS = 60_000
const DOWNLOAD_TIMEOUT_MS = 5 * 60_000
const RESPONSE_LIMIT = 1 << 20

export type Fetch = typeof fetch

export class HiggsfieldConfigError extends Error {}

export interface HiggsfieldResult {
  status: string
  images: { url: string }[]
  video: { url: string }
}

export function isTerminal(result: HiggsfieldResult): boolean {
  return ['completed', 'failed', 'nsfw', 'canceled'].includes(result.status)
}

export function isHTTPSURL(raw: string): boolean {
  try {
    const parsed = new URL(raw)
    return parsed.protocol === 'https:' && parsed.host !== ''
  } catch {
    return false
  }
}

export function higgsfieldErrorDetail(text: string): string {
  let detail: unknown
  try {
    detail = (JSON.parse(text) as { detail?: unknown })?.detail
  } catch {
    return 'no details'
  }
  if (typeof detail === 'string') return detail
  if (Array.isArray(detail) && detail.length > 0) {
    return detail.map((item) => (typeof item?.msg === 'string' ? item.msg : '')).join('; ')
  }
  return 'no details'
}

const PRICE_KEYS = ['usd', 'price_usd', 'cost_usd', 'estimated_usd', 'price', 'cost', 'total']
export const DECIMAL = /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/

function parsePrice(value: unknown): number | null {
  if (typeof value === 'number') return value >= 0 ? value : null
  if (typeof value !== 'string') return null
  const text = value.trim().replace(/^\$/, '')
  if (!DECIMAL.test(text)) return null
  const usd = Number(text)
  return usd >= 0 ? usd : null
}

export function findHiggsfieldPrice(raw: unknown, depth = 0): number | null {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return null
  const fields = raw as Record<string, unknown>
  for (const key of PRICE_KEYS) {
    if (!(key in fields)) continue
    const usd = parsePrice(fields[key])
    if (usd !== null) return usd
  }
  if (depth < 2) {
    for (const value of Object.values(fields)) {
      const usd = findHiggsfieldPrice(value, depth + 1)
      if (usd !== null) return usd
    }
  }
  return null
}

export function tokenPricedCeiling(): number {
  const raw = env('HIGGSFIELD_TOKEN_PRICED_ESTIMATE_USD')
  if (DECIMAL.test(raw) && Number(raw) > 0) return Number(raw)
  return 0.35
}

export function higgsfieldCredential(): string {
  let credential = env('HIGGSFIELD_API_KEY')
  if (credential === '') {
    const id = env('HIGGSFIELD_API_KEY_ID')
    const secret = env('HIGGSFIELD_API_KEY_SECRET')
    if (id !== '' && secret !== '') credential = `${id}:${secret}`
  }
  if (credential === '') {
    throw new HiggsfieldConfigError('Visual generation is not configured: set HIGGSFIELD_API_KEY on the server.')
  }
  return credential
}

function withTimeout(signal: AbortSignal | undefined, ms: number): AbortSignal {
  return signal ? AbortSignal.any([signal, AbortSignal.timeout(ms)]) : AbortSignal.timeout(ms)
}

export class HiggsfieldClient {
  readonly auth: string

  constructor(credential: string, private baseURL = HIGGSFIELD_BASE_URL, private fetcher: Fetch = fetch) {
    this.auth = `Key ${credential}`
  }

  static fromEnv(): HiggsfieldClient {
    return new HiggsfieldClient(higgsfieldCredential())
  }

  private async request(
    method: string,
    path: string,
    body?: unknown,
    headers: Record<string, string> = {},
    signal?: AbortSignal,
  ): Promise<string> {
    let response: Response
    try {
      response = await this.fetcher(this.baseURL + path, {
        method,
        headers: { Authorization: this.auth, 'Content-Type': 'application/json', ...headers },
        body: body === undefined ? undefined : JSON.stringify(body),
        redirect: 'manual',
        signal: withTimeout(signal, REQUEST_TIMEOUT_MS),
      })
    } catch {
      throw new Error('Higgsfield request failed or timed out')
    }
    let text = ''
    try {
      text = (await response.text()).slice(0, RESPONSE_LIMIT)
    } catch {
      text = ''
    }
    if (response.status < 200 || response.status >= 300) {
      throw new Error(`Higgsfield returned HTTP ${response.status}: ${higgsfieldErrorDetail(text)}`)
    }
    return text
  }

  private async requestJSON(
    method: string,
    path: string,
    body?: unknown,
    headers: Record<string, string> = {},
    signal?: AbortSignal,
  ): Promise<unknown> {
    const text = await this.request(method, path, body, headers, signal)
    try {
      return JSON.parse(text)
    } catch {
      throw new Error('Higgsfield returned an unexpected response')
    }
  }

  async uploadReference(data: Blob, contentType: string, signal?: AbortSignal): Promise<string> {
    const upload = (await this.requestJSON('POST', '/files/generate-upload-url', { content_type: contentType }, {}, signal)) as {
      upload_url?: unknown
      public_url?: unknown
      upload_headers?: unknown
    } | null
    const uploadURL = typeof upload?.upload_url === 'string' ? upload.upload_url : ''
    const publicURL = typeof upload?.public_url === 'string' ? upload.public_url : ''
    if (!isHTTPSURL(uploadURL) || !isHTTPSURL(publicURL)) throw new Error('Higgsfield returned an invalid upload URL')
    const headers = new Headers()
    if (upload?.upload_headers && typeof upload.upload_headers === 'object') {
      for (const [key, value] of Object.entries(upload.upload_headers as Record<string, unknown>)) {
        if (typeof value === 'string') headers.set(key, value)
      }
    }
    if (!headers.get('Content-Type')) headers.set('Content-Type', contentType)
    let response: Response
    try {
      response = await this.fetcher(uploadURL, { method: 'PUT', headers, body: data, signal: withTimeout(signal, REQUEST_TIMEOUT_MS) })
    } catch {
      throw new Error('uploading a reference image failed or timed out')
    }
    await response.body?.cancel()
    if (response.status < 200 || response.status >= 300) {
      throw new Error(`uploading a reference image returned HTTP ${response.status}`)
    }
    return publicURL
  }

  async submit(endpoint: string, body: Record<string, unknown>, idempotencyKey: string, signal?: AbortSignal): Promise<string> {
    const queued = (await this.requestJSON('POST', endpoint, body, { 'Idempotency-Key': idempotencyKey }, signal)) as {
      request_id?: unknown
    } | null
    const requestID = typeof queued?.request_id === 'string' ? queued.request_id : ''
    if (requestID === '' || /[/?#]/.test(requestID)) throw new Error('Higgsfield did not return a request id')
    return requestID
  }

  async estimate(endpoint: string, body: Record<string, unknown>, signal?: AbortSignal): Promise<number> {
    const text = await this.request('POST', '/estimate' + endpoint, body, {}, signal)
    let raw: unknown
    try {
      raw = JSON.parse(text)
    } catch {
      throw new Error('Higgsfield returned an unexpected response')
    }
    const usd = findHiggsfieldPrice(raw)
    if (usd !== null) return usd
    if ((raw as { type?: unknown } | null)?.type === 'description') return tokenPricedCeiling()
    throw new Error(`Higgsfield returned no price for this request (response: ${text.slice(0, 300)})`)
  }

  async cancel(requestID: string, signal?: AbortSignal): Promise<void> {
    await this.request('POST', `/requests/${encodeURIComponent(requestID)}/cancel`, undefined, {}, signal)
  }

  async deleteRequest(requestID: string, signal?: AbortSignal): Promise<void> {
    await this.request('DELETE', `/requests/${encodeURIComponent(requestID)}`, undefined, {}, signal)
  }

  async status(requestID: string, signal?: AbortSignal): Promise<HiggsfieldResult> {
    const raw = (await this.requestJSON('GET', `/requests/${encodeURIComponent(requestID)}/status`, undefined, {}, signal)) as
      | Record<
        string,
        unknown
      >
      | null
    const images = Array.isArray(raw?.images) ? raw.images : []
    const video = raw?.video && typeof raw.video === 'object' ? (raw.video as { url?: unknown }) : {}
    return {
      status: typeof raw?.status === 'string' ? raw.status : '',
      images: images.map((image) => ({ url: typeof image?.url === 'string' ? image.url : '' })),
      video: { url: typeof video.url === 'string' ? video.url : '' },
    }
  }

  async openOutput(rawURL: string, limit: number, signal?: AbortSignal): Promise<GeneratedOutput> {
    if (!isHTTPSURL(rawURL)) throw new Error('Higgsfield returned an invalid output URL')
    let response: Response
    try {
      response = await this.fetcher(rawURL, { signal: withTimeout(signal, DOWNLOAD_TIMEOUT_MS) })
    } catch {
      throw new Error('downloading the generated file failed')
    }
    if (response.status !== 200 || !response.body) {
      await response.body?.cancel()
      throw new Error(`downloading the generated file returned HTTP ${response.status}`)
    }
    const declared = Number(response.headers.get('content-length') ?? '')
    if (Number.isFinite(declared) && declared > limit) {
      await response.body.cancel()
      throw new Error(TOO_LARGE)
    }
    return await limitedOutput(response.body, limit)
  }
}

const TOO_LARGE = 'the generated file could not be read or is too large'
const SNIFF_LENGTH = 512

export interface GeneratedOutput {
  contentType: string
  stream: ReadableStream<Uint8Array>
  failure: () => string | null
}

export async function limitedOutput(body: ReadableStream<Uint8Array>, limit: number): Promise<GeneratedOutput> {
  const reader = body.getReader()
  const head: Uint8Array[] = []
  let size = 0
  let done = false
  try {
    while (size < SNIFF_LENGTH) {
      const chunk = await reader.read()
      if (chunk.done) {
        done = true
        break
      }
      head.push(chunk.value)
      size += chunk.value.length
    }
  } catch {
    throw new Error(TOO_LARGE)
  }
  if (size > limit) {
    await reader.cancel()
    throw new Error(TOO_LARGE)
  }
  const prefix = concat(head)
  let failure: string | null = null
  let sent = size
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      if (prefix.length > 0) controller.enqueue(prefix)
      if (done) controller.close()
    },
    async pull(controller) {
      if (done) return
      try {
        const chunk = await reader.read()
        if (chunk.done) {
          done = true
          controller.close()
          return
        }
        sent += chunk.value.length
        if (sent > limit) {
          failure = TOO_LARGE
          done = true
          await reader.cancel()
          controller.error(new Error(TOO_LARGE))
          return
        }
        controller.enqueue(chunk.value)
      } catch (err) {
        failure = TOO_LARGE
        done = true
        controller.error(err)
      }
    },
    async cancel() {
      done = true
      await reader.cancel()
    },
  })
  return { contentType: sniffContentType(prefix), stream, failure: () => failure }
}

function concat(chunks: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(chunks.reduce((sum, chunk) => sum + chunk.length, 0))
  let offset = 0
  for (const chunk of chunks) {
    out.set(chunk, offset)
    offset += chunk.length
  }
  return out
}

function startsWith(data: Uint8Array, signature: number[], offset = 0): boolean {
  if (data.length < offset + signature.length) return false
  return signature.every((byte, i) => data[offset + i] === byte)
}

const ascii = (text: string) => Array.from(text, (c) => c.charCodeAt(0))

function isMP4(data: Uint8Array): boolean {
  if (data.length < 12) return false
  const boxSize = ((data[0] << 24) | (data[1] << 16) | (data[2] << 8) | data[3]) >>> 0
  if (data.length < boxSize || boxSize % 4 !== 0) return false
  if (!startsWith(data, ascii('ftyp'), 4)) return false
  for (let st = 8; st < boxSize; st += 4) {
    if (st === 12) continue
    if (startsWith(data, ascii('mp4'), st)) return true
  }
  return false
}

export function sniffContentType(data: Uint8Array): string {
  if (startsWith(data, ascii('GIF87a')) || startsWith(data, ascii('GIF89a'))) return 'image/gif'
  if (startsWith(data, [0xff, 0xd8, 0xff])) return 'image/jpeg'
  if (startsWith(data, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png'
  if (startsWith(data, ascii('RIFF')) && startsWith(data, ascii('WEBPVP'), 8)) return 'image/webp'
  if (startsWith(data, ascii('RIFF')) && startsWith(data, ascii('AVI '), 8)) return 'video/avi'
  if (isMP4(data)) return 'video/mp4'
  if (startsWith(data, [0x1a, 0x45, 0xdf, 0xa3])) return 'video/webm'
  return 'application/octet-stream'
}

export function outputExtension(contentType: string): string {
  if (contentType === 'image/jpeg') return '.jpg'
  if (contentType === 'image/webp') return '.webp'
  if (contentType.startsWith('video/')) return '.mp4'
  return '.png'
}

export function mediaContentType(name: string): string {
  const dot = name.lastIndexOf('.')
  const ext = dot >= 0 ? name.slice(dot).toLowerCase() : ''
  switch (ext) {
    case '.png':
      return 'image/png'
    case '.webp':
      return 'image/webp'
    case '.mp4':
      return 'video/mp4'
    default:
      return 'image/jpeg'
  }
}
