export const RATE_LIMITED = 'platform rate limit reached'
export const RECONNECT_REQUIRED = 'the platform rejected the saved token; reconnect required'
export const NO_YOUTUBE_CHANNEL = 'this Google account has no YouTube channel'

export type PlatformErrorKind = 'rate_limited' | 'reconnect_required' | 'no_channel'

export class PlatformError extends Error {
  constructor(message: string, readonly kind: PlatformErrorKind | null = null) {
    super(message)
  }
}

export class SyncCanceledError extends Error {
  constructor() {
    super('context canceled')
  }
}

export const isRateLimited = (err: unknown) => err instanceof PlatformError && err.kind === 'rate_limited'
export const isReconnectRequired = (err: unknown) => err instanceof PlatformError && err.kind === 'reconnect_required'
export const isNoYouTubeChannel = (err: unknown) => err instanceof PlatformError && err.kind === 'no_channel'
export const isCanceled = (err: unknown) => err instanceof SyncCanceledError

export type Fetch = typeof fetch

const REQUEST_TIMEOUT_MS = 15_000

export async function platformFetch(
  fetcher: Fetch,
  label: string,
  url: string,
  init: RequestInit,
  signal?: AbortSignal,
): Promise<Response> {
  const timeout = AbortSignal.timeout(REQUEST_TIMEOUT_MS)
  try {
    return await fetcher(url, { ...init, signal: signal ? AbortSignal.any([signal, timeout]) : timeout })
  } catch (err) {
    if (signal?.aborted) throw new SyncCanceledError()
    const reason = err instanceof DOMException && err.name === 'TimeoutError' ? 'request timed out' : 'connection failed'
    throw new Error(`call ${label}: ${reason}`)
  }
}

export async function readBody(response: Response, label: string, signal?: AbortSignal): Promise<string> {
  try {
    return await response.text()
  } catch {
    if (signal?.aborted) throw new SyncCanceledError()
    throw new Error(`read ${label} response: body could not be read`)
  }
}

export function decodeJSON(text: string, label: string): unknown {
  try {
    const parsed = JSON.parse(text)
    if (parsed === null) return {}
    if (typeof parsed !== 'object') throw new Error('not an object')
    return parsed
  } catch (err) {
    throw new Error(`decode ${label} response: ${err instanceof Error ? err.message : 'invalid JSON'}`)
  }
}

export const text = (value: unknown): string => (typeof value === 'string' ? value : '')

export function object(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {}
}

export function list(value: unknown): unknown[] {
  return Array.isArray(value) ? value : []
}
