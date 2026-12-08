export interface DnsResolver {
  txt(name: string): Promise<string[]>
  ipv4(name: string): Promise<string[]>
}

export class DnsLookupError extends Error {}

interface DohAnswer {
  type: number
  data: string
}

interface DohResponse {
  Status: number
  Answer?: DohAnswer[]
}

const RECORD_TYPES = { A: 1, TXT: 16 } as const
const NOERROR = 0
const NXDOMAIN = 3

const PROVIDERS: { url: string; headers: Record<string, string> }[] = [
  { url: 'https://cloudflare-dns.com/dns-query', headers: { accept: 'application/dns-json' } },
  { url: 'https://dns.google/resolve', headers: { accept: 'application/json' } },
]

export function parseTxtData(data: string): string {
  const text = data.trim()
  if (!text.startsWith('"')) return text
  const bytes: number[] = []
  const encoder = new TextEncoder()
  let inQuotes = false
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (ch === '"') {
      inQuotes = !inQuotes
      continue
    }
    if (!inQuotes) continue
    if (ch === '\\' && i + 1 < text.length) {
      const digits = text.slice(i + 1, i + 4)
      if (/^\d{3}$/.test(digits)) {
        bytes.push(Number(digits) & 0xff)
        i += 3
      } else {
        bytes.push(...encoder.encode(text[i + 1]))
        i += 1
      }
      continue
    }
    bytes.push(...encoder.encode(ch))
  }
  return new TextDecoder().decode(new Uint8Array(bytes))
}

async function queryProvider(
  provider: (typeof PROVIDERS)[number],
  name: string,
  type: keyof typeof RECORD_TYPES,
  signal: AbortSignal,
): Promise<DohResponse> {
  const url = `${provider.url}?name=${encodeURIComponent(name)}&type=${type}`
  const response = await fetch(url, { headers: provider.headers, signal })
  if (!response.ok) {
    await response.body?.cancel()
    throw new DnsLookupError(`DNS-over-HTTPS returned HTTP ${response.status}`)
  }
  const body = await response.json()
  if (typeof body?.Status !== 'number') throw new DnsLookupError('DNS-over-HTTPS returned an invalid response')
  return body as DohResponse
}

async function lookup(name: string, type: keyof typeof RECORD_TYPES, signal: AbortSignal): Promise<string[]> {
  let lastError: unknown
  for (const provider of PROVIDERS) {
    if (signal.aborted) break
    try {
      const response = await queryProvider(provider, name, type, signal)
      if (response.Status === NXDOMAIN) return []
      if (response.Status !== NOERROR) throw new DnsLookupError(`DNS server returned status ${response.Status}`)
      return (response.Answer ?? []).filter((answer) => answer.type === RECORD_TYPES[type]).map((answer) => answer.data)
    } catch (err) {
      lastError = err
    }
  }
  const reason = signal.aborted ? 'timed out' : lastError instanceof Error ? lastError.message : String(lastError)
  throw new DnsLookupError(`lookup ${type} ${name}: ${reason}`)
}

export function dohResolver(signal: AbortSignal): DnsResolver {
  return {
    txt: async (name) => (await lookup(name, 'TXT', signal)).map(parseTxtData),
    ipv4: async (name) => (await lookup(name, 'A', signal)).map((data) => data.trim()),
  }
}
