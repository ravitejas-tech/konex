import { badRequest } from '../http.ts'

const RFC3339 = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,9}))?(Z|[+-]\d{2}:\d{2})$/
const LOCAL_T = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,9}))?$/
const LOCAL_SPACE = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,9}))?$/
const GO_STRING = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,9}))? ([+-]\d{4}) [A-Za-z]{3,5}$/
const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

function offsetMinutes(zone: string | undefined): number | null {
  if (!zone || zone === 'Z') return 0
  const match = /^([+-])(\d{2}):?(\d{2})$/.exec(zone)
  if (!match) return null
  const hours = Number(match[2])
  const minutes = Number(match[3])
  if (hours > 23 || minutes > 59) return null
  return (match[1] === '-' ? -1 : 1) * (hours * 60 + minutes)
}

function build(parts: (string | undefined)[], zone?: string): Date | null {
  const [year, month, day, hour, minute, second] = [0, 1, 2, 3, 4, 5].map((i) => Number(parts[i] ?? 0))
  const fraction = parts[6] ?? ''
  if (month < 1 || month > 12 || hour > 23 || minute > 59 || second > 59) return null
  const date = new Date(0)
  date.setUTCFullYear(year, month, 0)
  if (day < 1 || day > date.getUTCDate()) return null
  const offset = offsetMinutes(zone)
  if (offset === null) return null
  date.setUTCFullYear(year, month - 1, day)
  date.setUTCHours(hour, minute, second, Number((fraction + '000').slice(0, 3)))
  return new Date(date.getTime() - offset * 60_000)
}

function tryLayouts(value: string, layouts: { pattern: RegExp; zone: (m: RegExpExecArray) => string | undefined }[]): Date | null {
  for (const layout of layouts) {
    const match = layout.pattern.exec(value)
    if (!match) continue
    const parsed = build(match.slice(1, 8), layout.zone(match))
    if (parsed) return parsed
  }
  return null
}

const utc = () => undefined

export function parseProposalDate(raw: string): Date | null {
  return tryLayouts(raw, [
    { pattern: RFC3339, zone: (m) => m[8] },
    { pattern: LOCAL_T, zone: utc },
    { pattern: LOCAL_SPACE, zone: utc },
    { pattern: DATE_ONLY, zone: utc },
  ])
}

export function sameProposalDate(a: string, b: string): boolean {
  if (a === b) return true
  const x = parseProposalDate(a)
  const y = parseProposalDate(b)
  return x !== null && y !== null && x.getTime() === y.getTime()
}

export function parseLegacyDateTime(raw: string): Date | null {
  const value = raw.trim()
  if (value === '') return null
  const parsed = tryLayouts(value, [
    { pattern: RFC3339, zone: (m) => m[8] },
    { pattern: GO_STRING, zone: (m) => m[8] },
    { pattern: LOCAL_SPACE, zone: utc },
    { pattern: DATE_ONLY, zone: utc },
  ])
  if (!parsed) throw new Error(`unsupported date/time format ${JSON.stringify(value)}`)
  return parsed
}

export function formatShortDate(date: Date): string {
  return `${MONTHS[date.getUTCMonth()]} ${date.getUTCDate()}, ${date.getUTCFullYear()}`
}

export function validateSchedule(deadline: string, reminder: string): void {
  let end: Date | null = null
  if (deadline !== '') {
    end = parseProposalDate(deadline)
    if (!end) throw badRequest('Invalid deadline.')
  }
  if (reminder !== '') {
    const at = parseProposalDate(reminder)
    if (!at) throw badRequest('Invalid reminder date.')
    if (end && at.getTime() > end.getTime()) throw badRequest('Reminder date must be on or before the proposal deadline.')
  }
}

export function parseMailDate(value: string): Date {
  for (const candidate of [value, value.replace(/\([^)]*\)/g, ' ').trim()]) {
    const date = new Date(candidate)
    if (!Number.isNaN(date.getTime())) return date
  }
  throw new Error(`invalid Gmail reply date: ${JSON.stringify(value)}`)
}
