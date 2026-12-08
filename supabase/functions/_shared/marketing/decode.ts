// Decoders that mirror Go's encoding/json into typed structs: null or a missing field gives the
// zero value, a value of the wrong type is an error, and field names match case-insensitively.

export class DecodeError extends Error {}

export type Decoder<T> = (value: unknown) => T

function mismatch(): never {
  throw new DecodeError('JSON value has the wrong type')
}

function isMissing(value: unknown): value is null | undefined {
  return value === null || value === undefined
}

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export const text: Decoder<string> = (value) => (isMissing(value) ? '' : typeof value === 'string' ? value : mismatch())

export const integer: Decoder<number> = (value) =>
  isMissing(value) ? 0 : typeof value === 'number' && Number.isInteger(value) ? value : mismatch()

export function list<T>(item: Decoder<T>): Decoder<T[]> {
  return (value) => (isMissing(value) ? [] : Array.isArray(value) ? value.map(item) : mismatch())
}

export function nullable<T>(decoder: Decoder<T>): Decoder<T | null> {
  return (value) => (isMissing(value) ? null : decoder(value))
}

export const raw: Decoder<unknown> = (value) => value ?? null

function field(source: Record<string, unknown>, name: string): unknown {
  if (Object.hasOwn(source, name)) return source[name]
  const folded = name.toLowerCase()
  const match = Object.keys(source).find((key) => key.toLowerCase() === folded)
  return match === undefined ? undefined : source[match]
}

export function struct<T extends object>(fields: { [K in keyof T]: Decoder<T[K]> }): Decoder<T> {
  return (value) => {
    if (!isMissing(value) && !isPlainObject(value)) mismatch()
    const source = (value ?? {}) as Record<string, unknown>
    const result = {} as T
    for (const name of Object.keys(fields) as (keyof T & string)[]) {
      result[name] = fields[name](field(source, name))
    }
    return result
  }
}

export function decodeJSON<T>(content: string, decoder: Decoder<T>): T {
  return decoder(JSON.parse(content))
}
