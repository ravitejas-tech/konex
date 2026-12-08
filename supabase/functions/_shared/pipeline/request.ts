import type { Context } from 'hono'
import { ApiError, badRequest, readJSON } from '../http.ts'
import { asBody, type Body, BindError } from './bind.ts'

export async function readBody(c: Context, message: string): Promise<Body> {
  let decoded: unknown
  try {
    decoded = await readJSON<unknown>(c)
  } catch (err) {
    if (err instanceof ApiError && err.status === 400) throw badRequest(message)
    throw err
  }
  return bindOrFail(() => asBody(decoded), message)
}

export function bindOrFail<T>(bind: () => T, message: string): T {
  try {
    return bind()
  } catch (err) {
    if (err instanceof BindError) throw badRequest(message)
    throw err
  }
}
