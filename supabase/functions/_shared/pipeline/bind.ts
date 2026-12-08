export class BindError extends Error {}

export type Body = Record<string, unknown>

export function asBody(value: unknown): Body {
  if (value === null || value === undefined) return {}
  if (typeof value !== 'object' || Array.isArray(value)) throw new BindError('body must be a JSON object')
  return value as Body
}

function pick(body: Body, name: string): unknown {
  if (name in body) return body[name]
  const key = Object.keys(body).find((candidate) => candidate.toLowerCase() === name.toLowerCase())
  return key === undefined ? undefined : body[key]
}

export function bindString(body: Body, name: string): string {
  return bindStringPtr(body, name) ?? ''
}

export function bindStringPtr(body: Body, name: string): string | undefined {
  const value = pick(body, name)
  if (value === null || value === undefined) return undefined
  if (typeof value !== 'string') throw new BindError(`${name} must be a string`)
  return value
}

export function bindIntPtr(body: Body, name: string): number | undefined {
  const value = pick(body, name)
  if (value === null || value === undefined) return undefined
  if (typeof value !== 'number' || !Number.isSafeInteger(value)) throw new BindError(`${name} must be an integer`)
  return value
}

export function bindBoolPtr(body: Body, name: string): boolean | undefined {
  const value = pick(body, name)
  if (value === null || value === undefined) return undefined
  if (typeof value !== 'boolean') throw new BindError(`${name} must be a boolean`)
  return value
}

export function bindArray(body: Body, name: string): unknown[] {
  const value = pick(body, name)
  if (value === null || value === undefined) return []
  if (!Array.isArray(value)) throw new BindError(`${name} must be an array`)
  return value
}
