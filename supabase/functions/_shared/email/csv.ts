export interface EmailCSVRow {
  name: string
  email: string
  company?: string
  phone?: string
  title?: string
  industry?: string
  city?: string
  state?: string
  country?: string
  linkedin_url?: string
  website?: string
  source?: string
  category?: string
  row_number: number
  valid: boolean
  error?: string
}

export interface EmailCSVPreview {
  rows: EmailCSVRow[]
  valid_count: number
  invalid_count: number
  duplicate_count: number
}

const GO_SPACE = '\\t\\n\\v\\f\\r \\u0085\\u00a0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000'
const GO_TRIM = new RegExp(`^[${GO_SPACE}]+|[${GO_SPACE}]+$`, 'g')
const EMAIL_PATTERN = /^[^@\t\n\f\r ]+@[^@\t\n\f\r ]+\.[^@\t\n\f\r ]+$/
const HEADER_ERROR = "CSV must have a name column (or 'first name') and an 'email' column"

export function trimSpace(value: string): string {
  return value.replace(GO_TRIM, '')
}

export function isCSVEmail(value: string): boolean {
  return EMAIL_PATTERN.test(value)
}

export function fileExtension(filename: string): string {
  const index = filename.lastIndexOf('.')
  return index < 0 ? '' : filename.slice(index)
}

export class CSVParseError extends Error {}

const lengthNL = (line: string) => (line.endsWith('\n') ? 1 : 0)

export class CSVReader {
  private pos = 0

  constructor(private readonly text: string) {}

  private readLine(): string | null {
    if (this.pos >= this.text.length) return null
    const newline = this.text.indexOf('\n', this.pos)
    if (newline < 0) {
      let line = this.text.slice(this.pos)
      this.pos = this.text.length
      if (line.endsWith('\r')) line = line.slice(0, -1)
      return line
    }
    let line = this.text.slice(this.pos, newline + 1)
    this.pos = newline + 1
    if (line.endsWith('\r\n')) line = line.slice(0, -2) + '\n'
    return line
  }

  read(): string[] | null {
    let line: string | null
    do {
      line = this.readLine()
      if (line === null) return null
    } while (line.length === lengthNL(line))

    const fields: string[] = []
    let rest = line
    for (;;) {
      if (rest.length === 0 || rest[0] !== '"') {
        const comma = rest.indexOf(',')
        const field = comma >= 0 ? rest.slice(0, comma) : rest.slice(0, rest.length - lengthNL(rest))
        if (field.includes('"')) throw new CSVParseError('bare " in non-quoted-field')
        fields.push(field)
        if (comma < 0) return fields
        rest = rest.slice(comma + 1)
        continue
      }
      rest = rest.slice(1)
      let value = ''
      for (;;) {
        const quote = rest.indexOf('"')
        if (quote >= 0) {
          value += rest.slice(0, quote)
          rest = rest.slice(quote + 1)
          if (rest[0] === '"') {
            value += '"'
            rest = rest.slice(1)
          } else if (rest[0] === ',') {
            rest = rest.slice(1)
            fields.push(value)
            break
          } else if (rest.length === lengthNL(rest)) {
            fields.push(value)
            return fields
          } else {
            throw new CSVParseError('extraneous or missing " in quoted-field')
          }
        } else if (rest.length > 0) {
          value += rest
          rest = this.readLine() ?? ''
        } else {
          throw new CSVParseError('extraneous or missing " in quoted-field')
        }
      }
    }
  }
}

function decode(content: Uint8Array | string): string {
  if (typeof content === 'string') return content.startsWith('﻿') ? content.slice(1) : content
  const bytes = content[0] === 0xef && content[1] === 0xbb && content[2] === 0xbf ? content.subarray(3) : content
  return new TextDecoder('utf-8', { ignoreBOM: true }).decode(bytes)
}

function csvValue(row: string[], index: number | undefined): string {
  if (index === undefined || index < 0 || index >= row.length) return ''
  return trimSpace(row[index])
}

function csvColumn(row: string[], headers: Map<string, number>, ...names: string[]): string | undefined {
  for (const name of names) {
    if (!headers.has(name)) continue
    const value = trimSpace(csvValue(row, headers.get(name)))
    const cleaned = value.startsWith("'") ? value.slice(1) : value
    if (cleaned !== '') return cleaned
  }
  return undefined
}

function invalidHeader(preview: EmailCSVPreview): EmailCSVPreview {
  preview.rows.push({ name: '', email: '', row_number: 1, valid: false, error: HEADER_ERROR })
  preview.invalid_count = 1
  return preview
}

export function validateEmailCSV(content: Uint8Array | string, existingEmails: Set<string> | null): EmailCSVPreview {
  const preview: EmailCSVPreview = { rows: [], valid_count: 0, invalid_count: 0, duplicate_count: 0 }
  const reader = new CSVReader(decode(content))
  let header: string[] | null
  try {
    header = reader.read()
  } catch {
    return invalidHeader(preview)
  }
  if (header === null) return preview

  const headers = new Map<string, number>()
  header.forEach((value, index) => headers.set(trimSpace(value).toLowerCase(), index))
  const nameCol = headers.get('name')
  const firstNameCol = headers.get('first name') ?? headers.get('firstname')
  const lastNameCol = headers.get('last name') ?? headers.get('lastname')
  const emailCol = headers.get('email')
  if ((nameCol === undefined && firstNameCol === undefined) || emailCol === undefined) return invalidHeader(preview)

  const seen = new Set<string>()
  let lineNumber = 2
  for (;;) {
    let values: string[] | null
    try {
      values = reader.read()
    } catch {
      preview.invalid_count++
      preview.rows.push({ name: '', email: '', row_number: lineNumber, valid: false, error: 'Malformed CSV row' })
      lineNumber++
      continue
    }
    if (values === null) break

    const name = nameCol !== undefined
      ? csvValue(values, nameCol)
      : trimSpace(csvValue(values, firstNameCol) + ' ' + csvValue(values, lastNameCol))
    const row: EmailCSVRow = {
      name,
      email: trimSpace(csvValue(values, emailCol)).toLowerCase(),
      company: csvColumn(values, headers, 'company', 'company name', 'company_name'),
      phone: csvColumn(values, headers, 'phone', 'mobile phone', 'work direct phone', 'mobile', 'corporate phone', 'phone number'),
      title: csvColumn(values, headers, 'title', 'job title', 'designation'),
      industry: csvColumn(values, headers, 'industry'),
      city: csvColumn(values, headers, 'city'),
      state: csvColumn(values, headers, 'state'),
      country: csvColumn(values, headers, 'country'),
      linkedin_url: csvColumn(values, headers, 'person linkedin url', 'linkedin url', 'linkedin_url', 'linkedin'),
      website: csvColumn(values, headers, 'website', 'domain'),
      source: csvColumn(values, headers, 'source', 'lists'),
      category: csvColumn(values, headers, 'category'),
      row_number: lineNumber,
      valid: true,
    }
    lineNumber++

    let error = ''
    if (row.name === '') error = 'Missing name'
    else if (row.email === '') error = 'Missing email'
    else if (!isCSVEmail(row.email)) error = 'Invalid email format'
    else if (seen.has(row.email)) error = 'Duplicate in file'
    else if (existingEmails?.has(row.email)) error = 'Already in database'

    if (error === '') {
      seen.add(row.email)
      preview.valid_count++
    } else {
      row.valid = false
      row.error = error
      if (error === 'Duplicate in file' || error === 'Already in database') preview.duplicate_count++
      else preview.invalid_count++
    }
    preview.rows.push(row)
  }
  return preview
}
