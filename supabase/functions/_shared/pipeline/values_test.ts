import { assertEquals } from '@std/assert'
import { atoi, castFloat, castText, fields, formatF, formatFixed, formatG, quote, sentenize, sprint, trimSpace } from './values.ts'

Deno.test('formatG uses the shortest form, with an exponent outside 1e-4..1e6', () => {
  const cases: [number, string][] = [
    [0, '0'],
    [5, '5'],
    [1.5, '1.5'],
    [123456, '123456'],
    [1234567, '1.234567e+06'],
    [123456789, '1.23456789e+08'],
    [1e21, '1e+21'],
    [0.0001, '0.0001'],
    [0.00001, '1e-05'],
    [12.35, '12.35'],
    [-0.5, '-0.5'],
    [1e6, '1e+06'],
  ]
  for (const [value, want] of cases) assertEquals(formatG(value), want, `formatG(${value})`)
})

Deno.test('formatF never uses an exponent', () => {
  assertEquals(formatF(1500), '1500')
  assertEquals(formatF(1e21), '1000000000000000000000')
  assertEquals(formatF(1e-7), '0.0000001')
  assertEquals(formatF(0.1), '0.1')
  assertEquals(formatF(-0.5), '-0.5')
})

Deno.test('formatFixed rounds exact ties to even and everything else correctly', () => {
  const cases: [number, string][] = [
    [0.125, '0.12'],
    [0.375, '0.38'],
    [1.005, '1.00'],
    [2.675, '2.67'],
    [12.345, '12.35'],
    [0.005, '0.01'],
    [0.015, '0.01'],
    [0.025, '0.03'],
    [-0.125, '-0.12'],
    [1234567, '1234567.00'],
  ]
  for (const [value, want] of cases) assertEquals(formatFixed(value, 2), want, `formatFixed(${value})`)
})

Deno.test('sprint prints decoded JSON values', () => {
  assertEquals(sprint(true), 'true')
  assertEquals(sprint(['a', 1]), '[a 1]')
  assertEquals(sprint({ b: 1, a: 'x' }), 'map[a:x b:1]')
  assertEquals(sprint(null), '<nil>')
  assertEquals(sprint(1e21), '1e+21')
})

Deno.test('castText and castFloat convert like record fields do', () => {
  assertEquals(castText(1500), '1500')
  assertEquals(castText(1e21), '1000000000000000000000')
  assertEquals(castText(true), 'true')
  assertEquals(castText(null), '')
  assertEquals(castText(['a']), '')
  assertEquals(castText({ a: 1 }), '')
  assertEquals(castFloat('50'), 50)
  assertEquals(castFloat(' 50'), 0)
  assertEquals(castFloat('abc'), 0)
  assertEquals(castFloat(''), 0)
  assertEquals(castFloat('1e3'), 1000)
  assertEquals(castFloat('Inf'), Infinity)
  assertEquals(castFloat('5.'), 5)
  assertEquals(castFloat('.5'), 0.5)
  assertEquals(castFloat(true), 1)
  assertEquals(castFloat(null), 0)
  assertEquals(castFloat(12.5), 12.5)
})

Deno.test('atoi accepts only plain integers', () => {
  assertEquals(atoi('5'), 5)
  assertEquals(atoi('+5'), 5)
  assertEquals(atoi('-3'), -3)
  assertEquals(atoi('5.0'), 0)
  assertEquals(atoi(' 5'), 0)
  assertEquals(atoi('abc'), 0)
})

Deno.test('trimSpace and fields split on the same whitespace', () => {
  assertEquals(trimSpace('  hello\t\n'), 'hello')
  assertEquals(trimSpace('﻿x'), '﻿x')
  assertEquals(fields('  Acme   Corp\tLtd '), ['Acme', 'Corp', 'Ltd'])
  assertEquals(fields('   '), [])
})

Deno.test('quote and sentenize', () => {
  assertEquals(quote('abc'), '"abc"')
  assertEquals(quote('a"b\\c\n\x01'), '"a\\"b\\\\c\\n\\x01"')
  assertEquals(sentenize('explee sync failed: boom'), 'Explee sync failed: boom.')
  assertEquals(sentenize('Done!'), 'Done!')
})
