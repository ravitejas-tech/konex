import { assertEquals } from '@std/assert'
import { DEFAULT_SYNC_INTERVAL_MS, expleeSyncInterval, parseDuration } from './interval.ts'

Deno.test('parseDuration reads durations like 1h30m in milliseconds', () => {
  const cases: [string, number | null][] = [
    ['15m', 900_000],
    ['0', 0],
    ['+0', 0],
    ['-0', 0],
    ['0s', 0],
    ['1h30m', 5_400_000],
    ['.5h', 1_800_000],
    ['1.h', 3_600_000],
    ['-5m', -300_000],
    ['90s', 90_000],
    ['300ms', 300],
    ['2h45m30.5s', 9_930_500],
    ['1µs', 0.001],
    ['1', null],
    ['', null],
    ['abc', null],
    ['1d', null],
    ['.s', null],
    ['1constructor', null],
  ]
  for (const [text, want] of cases) assertEquals(parseDuration(text), want, JSON.stringify(text))
})

Deno.test('EXPLEE_SYNC_INTERVAL falls back to 15 minutes', () => {
  assertEquals(expleeSyncInterval(''), DEFAULT_SYNC_INTERVAL_MS)
  assertEquals(expleeSyncInterval('0'), 0)
  assertEquals(expleeSyncInterval('1h'), 3_600_000)
  const warn = console.warn
  console.warn = () => {}
  try {
    assertEquals(expleeSyncInterval('soon'), DEFAULT_SYNC_INTERVAL_MS)
  } finally {
    console.warn = warn
  }
})
