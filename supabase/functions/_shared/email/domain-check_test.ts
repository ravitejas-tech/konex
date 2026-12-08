import { assertEquals, assertRejects } from '@std/assert'
import type { DnsResolver } from './dns.ts'
import { isSingleDnsLabel, normalizeDomain, runDomainChecks } from './domain-check.ts'

function fakeResolver(txt: Record<string, string[]>, a: Record<string, string[] | Error>): DnsResolver {
  return {
    txt: (name) => Promise.resolve(txt[name] ?? []),
    ipv4: (name) => {
      const value = a[name]
      return value instanceof Error ? Promise.reject(value) : Promise.resolve(value ?? [])
    },
  }
}

Deno.test('normalizeDomain strips scheme, path and trailing dot', () => {
  assertEquals(normalizeDomain('  HTTPS://Example.com/path?q=1 '), 'example.com')
  assertEquals(normalizeDomain('http://example.com.'), 'example.com')
  assertEquals(normalizeDomain('example.com'), 'example.com')
  assertEquals(normalizeDomain('/'), '')
})

Deno.test('isSingleDnsLabel rejects dots, spaces and slashes', () => {
  assertEquals(isSingleDnsLabel('google'), true)
  for (const bad of ['a.b', 'a b', 'a/b', 'a\\b']) assertEquals(isSingleDnsLabel(bad), false)
})

Deno.test('runDomainChecks scores a fully configured, unlisted domain 100', async () => {
  const result = await runDomainChecks(
    fakeResolver(
      {
        'example.com': ['google-site-verification=x', ' v=spf1 include:_spf.google.com ~all '],
        'google._domainkey.example.com': ['v=DKIM1; k=rsa; p=MIIB'],
        '_dmarc.example.com': ['v=DMARC1; p=none'],
      },
      { 'example.com': ['93.184.216.34'], '34.216.184.93.zen.spamhaus.org': ['127.255.255.254'] },
    ),
    'example.com',
    'google',
  )
  assertEquals(result, {
    spf_status: 'pass',
    spf_record: 'v=spf1 include:_spf.google.com ~all',
    dkim_status: 'pass',
    dmarc_status: 'pass',
    dmarc_record: 'v=DMARC1; p=none',
    is_blacklisted: false,
    blacklists_found: '',
    health_score: 100,
  })
})

Deno.test('runDomainChecks reports missing records and sorted blacklists', async () => {
  const result = await runDomainChecks(
    fakeResolver({ 'google._domainkey.example.com': ['anything'] }, {
      'example.com': ['10.0.0.1', '2001:db8::1'],
      '1.0.0.10.bl.spamcop.net': ['127.0.0.2'],
      '1.0.0.10.b.barracudacentral.org': ['127.0.0.2'],
    }),
    'example.com',
    'google',
  )
  assertEquals(result.spf_status, 'missing')
  assertEquals(result.dkim_status, 'pass')
  assertEquals(result.dmarc_status, 'missing')
  assertEquals(result.is_blacklisted, true)
  assertEquals(result.blacklists_found, 'b.barracudacentral.org, bl.spamcop.net')
  assertEquals(result.health_score, 25)
})

Deno.test('runDomainChecks fails when a lookup errors', async () => {
  await assertRejects(
    () => runDomainChecks(fakeResolver({}, { 'example.com': new Error('SERVFAIL') }), 'example.com', 'google'),
    AggregateError,
    'lookup domain addresses: SERVFAIL',
  )
})
