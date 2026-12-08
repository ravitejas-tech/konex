import { assertEquals } from '@std/assert'
import { parseTxtData } from './dns.ts'

Deno.test('parseTxtData joins quoted character-strings', () => {
  assertEquals(parseTxtData('"v=spf1 include:_spf.google.com ~all"'), 'v=spf1 include:_spf.google.com ~all')
  assertEquals(parseTxtData('"v=DKIM1; k=rsa; p=MIIB" "IjANBg"'), 'v=DKIM1; k=rsa; p=MIIBIjANBg')
})

Deno.test('parseTxtData unescapes quotes, backslashes and decimal bytes', () => {
  assertEquals(parseTxtData('"say \\"hi\\" \\\\ ok"'), 'say "hi" \\ ok')
  assertEquals(parseTxtData('"caf\\195\\169"'), 'café')
})

Deno.test('parseTxtData keeps unquoted data as is', () => {
  assertEquals(parseTxtData('v=DMARC1; p=none'), 'v=DMARC1; p=none')
})
