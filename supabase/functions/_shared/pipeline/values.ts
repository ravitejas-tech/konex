const SPACE = '\\t\\n\\v\\f\\r \\u0085\\u00A0\\u1680\\u2000-\\u200A\\u2028\\u2029\\u202F\\u205F\\u3000'
const EDGE_SPACE = new RegExp(`^[${SPACE}]+|[${SPACE}]+$`, 'g')
const SPACE_RUN = new RegExp(`[${SPACE}]+`)

export function trimSpace(value: string): string {
  return value.replace(EDGE_SPACE, '')
}

export function fields(value: string): string[] {
  return value.split(SPACE_RUN).filter((part) => part !== '')
}

function shortestDigits(value: number): { digits: string; exp: number } {
  const [mantissa, exponent] = value.toExponential().split('e')
  return { digits: mantissa.replace('.', ''), exp: Number(exponent) }
}

function plainDigits(digits: string, exp: number): string {
  const point = exp + 1
  if (point <= 0) return '0.' + '0'.repeat(-point) + digits
  if (point >= digits.length) return digits + '0'.repeat(point - digits.length)
  return digits.slice(0, point) + '.' + digits.slice(point)
}

function special(value: number): string | null {
  if (Number.isNaN(value)) return 'NaN'
  if (value === Infinity) return '+Inf'
  if (value === -Infinity) return '-Inf'
  if (value === 0) return Object.is(value, -0) ? '-0' : '0'
  return null
}

export function formatG(value: number): string {
  const fixed = special(value)
  if (fixed !== null) return fixed
  const sign = value < 0 ? '-' : ''
  const { digits, exp } = shortestDigits(Math.abs(value))
  if (exp < -4 || exp >= 6) {
    const mantissa = digits.length > 1 ? `${digits[0]}.${digits.slice(1)}` : digits
    const abs = Math.abs(exp)
    return `${sign}${mantissa}e${exp < 0 ? '-' : '+'}${abs < 10 ? '0' : ''}${abs}`
  }
  return sign + plainDigits(digits, exp)
}

export function formatF(value: number): string {
  const fixed = special(value)
  if (fixed !== null) return fixed
  const { digits, exp } = shortestDigits(Math.abs(value))
  return (value < 0 ? '-' : '') + plainDigits(digits, exp)
}

export function formatFixed(value: number, places: number): string {
  const rounded = value.toFixed(places)
  if (!Number.isFinite(value) || Math.abs(value) >= 1e21) return rounded
  const exact = Math.abs(value).toFixed(100)
  const cut = exact.indexOf('.') + 1 + places
  if (!/^50*$/.test(exact.slice(cut))) return rounded
  const kept = exact.slice(0, cut).replace(/\.$/, '')
  const last = Number(kept[kept.length - 1])
  return last % 2 === 0 ? (value < 0 ? '-' : '') + kept : rounded
}

export function sprint(value: unknown): string {
  if (value === null || value === undefined) return '<nil>'
  if (typeof value === 'string') return value
  if (typeof value === 'number') return formatG(value)
  if (typeof value === 'boolean') return value ? 'true' : 'false'
  if (Array.isArray(value)) return `[${value.map(sprint).join(' ')}]`
  if (typeof value === 'object') {
    const record = value as Record<string, unknown>
    return `map[${Object.keys(record).sort().map((key) => `${key}:${sprint(record[key])}`).join(' ')}]`
  }
  return String(value)
}

export function castText(value: unknown): string {
  if (typeof value === 'string') return value
  if (typeof value === 'number') return formatF(value)
  if (typeof value === 'boolean') return value ? 'true' : 'false'
  return ''
}

const DECIMAL = /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/
const NON_FINITE = /^[+-]?(inf|infinity|nan)$/i

export function castFloat(value: unknown): number {
  if (typeof value === 'number') return value
  if (typeof value === 'boolean') return value ? 1 : 0
  if (typeof value === 'string') {
    if (DECIMAL.test(value)) return Number(value)
    if (NON_FINITE.test(value)) return /nan/i.test(value) ? NaN : value.startsWith('-') ? -Infinity : Infinity
  }
  return 0
}

export function atoi(value: string): number {
  return /^[+-]?\d+$/.test(value) ? Number(value) : 0
}

export function quote(value: string): string {
  const named: Record<string, string> = { '\x07': '\\a', '\b': '\\b', '\f': '\\f', '\n': '\\n', '\r': '\\r', '\t': '\\t', '\v': '\\v' }
  let out = '"'
  for (const ch of value) {
    const code = ch.codePointAt(0) ?? 0
    if (ch === '"' || ch === '\\') out += '\\' + ch
    else if (named[ch]) out += named[ch]
    else if (code < 0x20 || code === 0x7f) out += '\\x' + code.toString(16).padStart(2, '0')
    else if (code >= 0x80 && code < 0xa0) out += '\\u' + code.toString(16).padStart(4, '0')
    else out += ch
  }
  return out + '"'
}

export function sentenize(message: string): string {
  const text = message.trim()
  if (text === '') return ''
  const capitalized = text[0].toUpperCase() + text.slice(1)
  return /[.?!]$/.test(capitalized) ? capitalized : capitalized + '.'
}
