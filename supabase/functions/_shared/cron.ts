import type { MiddlewareHandler } from 'hono'
import { env } from './env.ts'
import { unauthorized } from './http.ts'

function constantTimeEqual(a: string, b: string): boolean {
  const left = new TextEncoder().encode(a)
  const right = new TextEncoder().encode(b)
  if (left.length !== right.length) return false
  let diff = 0
  for (let i = 0; i < left.length; i++) diff |= left[i] ^ right[i]
  return diff === 0
}

export const requireCronSecret: MiddlewareHandler = async (c, next) => {
  const expected = env('CRON_SECRET')
  const given = c.req.header('x-cron-secret') ?? ''
  if (expected === '' || !constantTimeEqual(given, expected)) throw unauthorized('Invalid cron secret.')
  await next()
}

declare const EdgeRuntime: { waitUntil(promise: Promise<unknown>): void } | undefined

export function runInBackground(label: string, task: () => Promise<unknown>): void {
  const promise = task().catch((err) => console.error(`${label} failed`, err))
  if (typeof EdgeRuntime !== 'undefined' && EdgeRuntime?.waitUntil) EdgeRuntime.waitUntil(promise)
}
