import type { DnsResolver } from './dns.ts'

export const BLACKLIST_ZONES = [
  'zen.spamhaus.org',
  'bl.spamcop.net',
  'dnsbl.sorbs.net',
  'b.barracudacentral.org',
  'dnsbl-1.uceprotect.net',
]

export interface DomainCheckResult {
  spf_status: string
  spf_record: string
  dkim_status: string
  dmarc_status: string
  dmarc_record: string
  is_blacklisted: boolean
  blacklists_found: string
  health_score: number
}

export function normalizeDomain(value: string): string {
  let domain = value.toLowerCase().trim()
  if (domain.startsWith('https://')) domain = domain.slice('https://'.length)
  if (domain.startsWith('http://')) domain = domain.slice('http://'.length)
  const slash = domain.indexOf('/')
  if (slash >= 0) domain = domain.slice(0, slash)
  return domain.endsWith('.') ? domain.slice(0, -1) : domain
}

export function isSingleDnsLabel(selector: string): boolean {
  return !/[. /\\]/.test(selector)
}

function reversedIPv4(address: string): string | null {
  const octets = address.split('.')
  if (octets.length !== 4 || !octets.every((o) => /^(0|[1-9]\d{0,2})$/.test(o) && Number(o) <= 255)) return null
  return octets.reverse().join('.')
}

// 127.255.255.x is a DNSBL refusing the resolver that asked, not a listing.
function isListing(addresses: string[]): boolean {
  return addresses.some((address) => !address.startsWith('127.255.255.'))
}

export async function runDomainChecks(resolver: DnsResolver, domain: string, selector: string): Promise<DomainCheckResult> {
  const errors: string[] = []
  const settle = async <T>(label: string, task: Promise<T>, fallback: T): Promise<T> => {
    try {
      return await task
    } catch (err) {
      errors.push(`${label}: ${err instanceof Error ? err.message : String(err)}`)
      return fallback
    }
  }

  const [txtRecords, dkimRecords, dmarcRecords, hosts] = await Promise.all([
    settle('lookup SPF records', resolver.txt(domain), []),
    settle('lookup DKIM records', resolver.txt(`${selector}._domainkey.${domain}`), []),
    settle('lookup DMARC records', resolver.txt(`_dmarc.${domain}`), []),
    settle('lookup domain addresses', resolver.ipv4(domain), []),
  ])

  const result: DomainCheckResult = {
    spf_status: 'missing',
    spf_record: '',
    dkim_status: 'missing',
    dmarc_status: 'missing',
    dmarc_record: '',
    is_blacklisted: false,
    blacklists_found: '',
    health_score: 0,
  }
  const spf = txtRecords.find((record) => record.trim().toLowerCase().startsWith('v=spf1'))
  if (spf !== undefined) {
    result.spf_status = 'pass'
    result.spf_record = spf.trim()
  }
  if (dkimRecords.length > 0) result.dkim_status = 'pass'
  const dmarc = dmarcRecords.find((record) => record.trim().toLowerCase().startsWith('v=dmarc1'))
  if (dmarc !== undefined) {
    result.dmarc_status = 'pass'
    result.dmarc_record = dmarc.trim()
  }

  const found = new Set<string>()
  const checks: Promise<void>[] = []
  for (const host of hosts) {
    const reversed = reversedIPv4(host)
    if (!reversed) continue
    for (const zone of BLACKLIST_ZONES) {
      checks.push(
        settle(`check blacklist ${zone}`, resolver.ipv4(`${reversed}.${zone}`), []).then((addresses) => {
          if (isListing(addresses)) found.add(zone)
        }),
      )
    }
  }
  await Promise.all(checks)
  if (errors.length > 0) throw new AggregateError([], errors.join('\n'))

  const blacklists = [...found].sort()
  result.is_blacklisted = blacklists.length > 0
  result.blacklists_found = blacklists.join(', ')
  for (const status of [result.spf_status, result.dkim_status, result.dmarc_status]) {
    if (status === 'pass') result.health_score += 25
  }
  if (!result.is_blacklisted) result.health_score += 25
  return result
}
