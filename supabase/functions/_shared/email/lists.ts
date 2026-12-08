import { trimSpace } from './csv.ts'

export const MAX_LIST_NAME_LENGTH = 120
export const MAX_LIST_DESCRIPTION_LENGTH = 500
export const MAX_LEADS_PER_ADDITION = 5000
export const LIST_MEMBER_PAGE_SIZE = 20
export const LEAD_PAGE_SIZE = 20
export const MAX_PASTED_ADDRESSES = 20000

export interface ListAddResult {
  added: number
  already_in_list: number
  excluded: number
}

export interface LeadFilter {
  q: string
  status: string
  tag: string
  industry: string
  country: string
  category: string
  source: string
}

export const LEAD_FILTER_KEYS = ['q', 'status', 'tag', 'industry', 'country', 'category', 'source'] as const

export function leadFilterFrom(read: (key: string) => string): LeadFilter {
  const filter = {} as LeadFilter
  for (const key of LEAD_FILTER_KEYS) filter[key] = read(key)
  return filter
}

export function parsePositiveInt(value: string): number | null {
  let n = 0
  for (const ch of value) {
    if (ch < '0' || ch > '9' || n > 1_000_000) return null
    n = n * 10 + (ch.charCodeAt(0) - 48)
  }
  return n < 1 ? null : n
}

const byteLength = (value: string) => new TextEncoder().encode(value).length

export function cleanEmailListInput(name: string, description: string): { name: string; description: string; problem: string } {
  const input = { name: trimSpace(name), description: trimSpace(description), problem: '' }
  if (input.name === '') input.problem = 'List name is required.'
  else if (byteLength(input.name) > MAX_LIST_NAME_LENGTH) input.problem = 'List name is too long.'
  else if (byteLength(input.description) > MAX_LIST_DESCRIPTION_LENGTH) input.problem = 'List description is too long.'
  return input
}

const LOCAL_PART_CHAR = /[A-Za-z0-9._%+'\-]/
const DOMAIN_PART = /[A-Za-z0-9\-]+(?:\.[A-Za-z0-9\-]+)*\.[A-Za-z]{2,}/y
const DOMAIN_WINDOW = 4096

export function extractPastedEmails(text: string, limit: number): string[] {
  const found: string[] = []
  let consumed = 0
  let at = text.indexOf('@')
  while (at >= 0 && found.length < limit) {
    let start = at
    while (start > consumed && LOCAL_PART_CHAR.test(text[start - 1])) start--
    if (start < at) {
      DOMAIN_PART.lastIndex = 0
      const domain = DOMAIN_PART.exec(text.slice(at + 1, at + 1 + DOMAIN_WINDOW))
      if (domain) {
        consumed = at + 1 + domain[0].length
        found.push(text.slice(start, consumed))
        at = text.indexOf('@', consumed)
        continue
      }
    }
    at = text.indexOf('@', at + 1)
  }
  return found
}

export function uniqueLowercase(addresses: string[]): string[] {
  return [...new Set(addresses.map((address) => address.toLowerCase()))]
}
