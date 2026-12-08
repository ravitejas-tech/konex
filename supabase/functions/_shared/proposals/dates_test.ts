import { assertEquals, assertThrows } from '@std/assert'
import { ApiError } from '../http.ts'
import {
  formatShortDate, parseLegacyDateTime, parseMailDate, parseProposalDate, sameProposalDate, validateSchedule,
} from './dates.ts'

Deno.test('parseLegacyDateTime accepts the scheduler layouts', () => {
  for (const raw of ['2026-10-21T17:00:00Z', '2026-10-21 17:00:00 +0000 UTC', '2026-10-21 17:00:00', '2026-10-21']) {
    const parsed = parseLegacyDateTime(raw)
    assertEquals(parsed instanceof Date, true, raw)
  }
  assertEquals(parseLegacyDateTime(''), null)
  assertEquals(parseLegacyDateTime('   '), null)
  assertThrows(() => parseLegacyDateTime('not a date'))
})

Deno.test('parseLegacyDateTime applies offsets and compares like Go', () => {
  const deadline = parseLegacyDateTime('2026-10-21 17:00:00 +0000 UTC')!
  assertEquals(deadline.toISOString(), '2026-10-21T17:00:00.000Z')
  assertEquals(deadline.getTime() < Date.UTC(2026, 9, 22), true)
  assertEquals(parseLegacyDateTime('2026-10-21T17:00:00+05:30')!.toISOString(), '2026-10-21T11:30:00.000Z')
  assertEquals(parseLegacyDateTime('2026-10-21 17:00:00.123456 -0700 MST')!.toISOString(), '2026-10-22T00:00:00.123Z')
})

Deno.test('parseProposalDate accepts the lifecycle layouts and rejects impossible dates', () => {
  assertEquals(parseProposalDate('2027-01-01T00:00:00Z')!.toISOString(), '2027-01-01T00:00:00.000Z')
  assertEquals(parseProposalDate('2027-01-01T10:20:30.5')!.toISOString(), '2027-01-01T10:20:30.500Z')
  assertEquals(parseProposalDate('2027-01-01 10:20:30')!.toISOString(), '2027-01-01T10:20:30.000Z')
  assertEquals(parseProposalDate('2027-01-01')!.toISOString(), '2027-01-01T00:00:00.000Z')
  for (const raw of ['', '2027-02-30', '2027-13-01', '2027-01-01T24:00:00Z', 'tomorrow', '2027-01-01 10:20:30 +0000 UTC']) {
    assertEquals(parseProposalDate(raw), null, raw)
  }
})

Deno.test('sameProposalDate compares instants', () => {
  assertEquals(sameProposalDate('2027-01-01T00:00:00Z', '2027-01-01T00:00:00.000Z'), true)
  assertEquals(sameProposalDate('2027-01-01', '2027-01-01T00:00:00Z'), true)
  assertEquals(sameProposalDate('2027-01-01', '2027-01-02'), false)
  assertEquals(sameProposalDate('', ''), true)
  assertEquals(sameProposalDate('', '2027-01-01'), false)
})

Deno.test('validateSchedule rejects a reminder after the deadline', () => {
  const error = assertThrows(() => validateSchedule('2027-01-01T00:00:00Z', '2027-01-02T00:00:00Z'), ApiError)
  assertEquals(error.message, 'Reminder date must be on or before the proposal deadline.')
  assertEquals(assertThrows(() => validateSchedule('soon', ''), ApiError).message, 'Invalid deadline.')
  assertEquals(assertThrows(() => validateSchedule('', 'soon'), ApiError).message, 'Invalid reminder date.')
  validateSchedule('2027-01-02T00:00:00Z', '2027-01-01T00:00:00Z')
  validateSchedule('', '')
})

Deno.test('formatShortDate matches the Go reminder layout', () => {
  assertEquals(formatShortDate(new Date(Date.UTC(2026, 9, 2, 23))), 'Oct 2, 2026')
})

Deno.test('parseMailDate reads RFC 2822 reply dates', () => {
  assertEquals(parseMailDate('Wed, 21 Oct 2026 10:00:00 +0000').toISOString(), '2026-10-21T10:00:00.000Z')
  assertEquals(parseMailDate('Wed, 21 Oct 2026 12:00:00 +0200 (CEST)').toISOString(), '2026-10-21T10:00:00.000Z')
  assertThrows(() => parseMailDate('yesterday-ish'))
})
