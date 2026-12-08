import type { Context } from 'hono'
import { ApiError, badRequest, readJSON } from '../http.ts'

export const DEFAULT_BODY_LIMIT = 32 << 20

export type Body = Record<string, unknown>

export async function bindJSON(c: Context, message: string, limitBytes = DEFAULT_BODY_LIMIT): Promise<Body> {
  let body: unknown
  try {
    body = await readJSON<unknown>(c, limitBytes)
  } catch (err) {
    if (err instanceof ApiError && err.status === 400) throw badRequest(message)
    throw err
  }
  if (body === null) return {}
  if (typeof body !== 'object' || Array.isArray(body)) throw badRequest(message)
  return body as Body
}

export function fields(body: Body, message: string) {
  const fail = () => badRequest(message)
  return {
    string(key: string): string {
      return this.optionalString(key) ?? ''
    },
    optionalString(key: string): string | null {
      const value = body[key]
      if (value === undefined || value === null) return null
      if (typeof value !== 'string') throw fail()
      return value
    },
    int(key: string): number | null {
      const value = body[key]
      if (value === undefined || value === null) return null
      if (typeof value !== 'number' || !Number.isInteger(value)) throw fail()
      return value
    },
    bool(key: string): boolean | null {
      const value = body[key]
      if (value === undefined || value === null) return null
      if (typeof value !== 'boolean') throw fail()
      return value
    },
    strings(key: string): string[] {
      const value = body[key]
      if (value === undefined || value === null) return []
      if (!Array.isArray(value)) throw fail()
      return value.map((item) => {
        if (item === null) return ''
        if (typeof item !== 'string') throw fail()
        return item
      })
    },
  }
}
