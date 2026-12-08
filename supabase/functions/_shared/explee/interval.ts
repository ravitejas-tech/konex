export const DEFAULT_SYNC_INTERVAL_MS = 15 * 60_000

const UNIT_MS = new Map<string, number>([
  ['ns', 1e-6],
  ['us', 1e-3],
  ['\u00b5s', 1e-3],
  ['\u03bcs', 1e-3],
  ['ms', 1],
  ['s', 1000],
  ['m', 60_000],
  ['h', 3_600_000],
])

export function parseDuration(text: string): number | null {
  let rest = text
  let negative = false
  if (rest !== '' && (rest[0] === '-' || rest[0] === '+')) {
    negative = rest[0] === '-'
    rest = rest.slice(1)
  }
  if (rest === '0') return 0
  if (rest === '') return null
  let total = 0
  while (rest !== '') {
    const segment = /^(\d*)(?:\.(\d*))?/.exec(rest)!
    const [whole, integer, fraction] = segment
    if (integer === '' && (fraction ?? '') === '') return null
    rest = rest.slice(whole.length)
    const unit = /^[^\d.]*/.exec(rest)![0]
    if (unit === '') return null
    const scale = UNIT_MS.get(unit)
    if (scale === undefined) return null
    rest = rest.slice(unit.length)
    total += Number(`${integer || '0'}.${fraction || '0'}`) * scale
  }
  return negative ? -total : total
}

export function expleeSyncInterval(raw: string): number {
  if (raw === '') return DEFAULT_SYNC_INTERVAL_MS
  const interval = parseDuration(raw)
  if (interval === null) {
    console.warn(`invalid EXPLEE_SYNC_INTERVAL "${raw}", using 15m0s`)
    return DEFAULT_SYNC_INTERVAL_MS
  }
  return interval
}
