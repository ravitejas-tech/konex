export function pbDate(value: Date | string | null | undefined): string {
  if (value === null || value === undefined || value === '') return ''
  const date = value instanceof Date ? value : new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return date.toISOString().replace('T', ' ')
}

export function nowPB(): string {
  return pbDate(new Date())
}

export function str(value: unknown): string {
  if (value === null || value === undefined) return ''
  if (value instanceof Date) return pbDate(value)
  return typeof value === 'string' ? value : String(value)
}

export function num(value: unknown): number {
  const n = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(n) ? n : 0
}
