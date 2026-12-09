export function parseDate(value?: string | null): Date | null {
  if (!value) return null
  const date = new Date(value.includes('T') || value.endsWith('Z') ? value : value.replace(' ', 'T'))
  return Number.isNaN(date.getTime()) ? null : date
}

export function shortDate(value?: string | null): string {
  const date = parseDate(value)
  if (!date) return ''
  const sameYear = date.getFullYear() === new Date().getFullYear()
  return date.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: sameYear ? undefined : 'numeric' })
}

export function shortTime(value?: string | null): string {
  const date = parseDate(value)
  return date ? date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }) : ''
}

export function dateTime(value?: string | null): string {
  const date = parseDate(value)
  return date ? `${shortDate(value)}, ${shortTime(value)}` : ''
}

export function plural(count: number, one: string, many = `${one}s`): string {
  return `${count.toLocaleString()} ${count === 1 ? one : many}`
}
