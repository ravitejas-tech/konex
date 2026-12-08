const encoder = new TextEncoder()

export function byteLength(value: string): number {
  return encoder.encode(value).length
}

export function truncateBytes(value: string, max: number): string {
  if (byteLength(value) <= max) return value
  let out = ''
  let size = 0
  for (const char of value) {
    const width = byteLength(char)
    if (size + width > max) break
    out += char
    size += width
  }
  return out
}

export function firstNonEmpty(...values: string[]): string {
  return values.find((value) => value !== '') ?? ''
}

export function capitalize(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1)
}

export function sortedKeys<T extends Record<string, unknown>>(value: T): T {
  return Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) as T
}

export function indentJSON(value: unknown): string {
  return JSON.stringify(value, null, 2)
}

export function sliceJSONObject(content: string): string {
  const text = content.trim()
  const start = text.indexOf('{')
  const end = text.lastIndexOf('}')
  return start >= 0 && end > start ? text.slice(start, end + 1) : text
}

export function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err)
}
