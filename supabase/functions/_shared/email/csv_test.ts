import { assert, assertEquals, assertStringIncludes } from '@std/assert'
import { CSVParseError, CSVReader, fileExtension, trimSpace, validateEmailCSV } from './csv.ts'

function readAll(text: string): (string[] | 'error')[] {
  const reader = new CSVReader(text)
  const out: (string[] | 'error')[] = []
  for (;;) {
    try {
      const record = reader.read()
      if (record === null) return out
      out.push(record)
    } catch (err) {
      assert(err instanceof CSVParseError)
      out.push('error')
    }
  }
}

Deno.test('validateEmailCSV tracks invalid and duplicate rows', () => {
  const preview = validateEmailCSV(
    '﻿Name,Email,Company\n' +
      'Alex Doe,ALEX@example.com,Acme\n' +
      'Alex Duplicate,alex@example.com,Other\n' +
      'Existing,known@example.com,Known Co\n' +
      ',missing-name@example.com,\n' +
      'Invalid,not-an-email,\n',
    new Set(['known@example.com']),
  )
  assertEquals(preview.valid_count, 1)
  assertEquals(preview.invalid_count, 2)
  assertEquals(preview.duplicate_count, 2)
  assertEquals(preview.rows.length, 5)
  assertEquals(preview.rows[0].email, 'alex@example.com')
  assert(preview.rows[0].valid)
  assertEquals(preview.rows[0].company, 'Acme')
  assertEquals(preview.rows[1].error, 'Duplicate in file')
  assertEquals(preview.rows[2].error, 'Already in database')
  assertEquals(preview.rows[3].error, 'Missing name')
  assertEquals(preview.rows[4].error, 'Invalid email format')
  assertEquals(preview.rows.map((row) => row.row_number), [2, 3, 4, 5, 6])
})

Deno.test('validateEmailCSV handles header aliases and the Excel text prefix', () => {
  const preview = validateEmailCSV(
    'First Name,Last Name,Email,Mobile Phone,Person LinkedIn URL\n' +
      "Jamie,Smith,jamie@example.com,'+1 555 0100,https://example.com/profile\n",
    null,
  )
  assertEquals(preview.valid_count, 1)
  assertEquals(preview.rows.length, 1)
  const row = preview.rows[0]
  assertEquals(row.name, 'Jamie Smith')
  assertEquals(row.phone, '+1 555 0100')
  assertEquals(row.linkedin_url, 'https://example.com/profile')
  assertEquals(row.company, undefined)
})

Deno.test('validateEmailCSV reports missing required headers', () => {
  const preview = validateEmailCSV('Company,Email\nAcme,alex@example.com\n', null)
  assertEquals(preview.valid_count, 0)
  assertEquals(preview.invalid_count, 1)
  assertEquals(preview.rows.length, 1)
  assertEquals(preview.rows[0].row_number, 1)
  assertStringIncludes(preview.rows[0].error ?? '', 'name column')
})

Deno.test('validateEmailCSV returns an empty preview for an empty file', () => {
  assertEquals(validateEmailCSV(new Uint8Array([0xef, 0xbb, 0xbf]), null), {
    rows: [],
    valid_count: 0,
    invalid_count: 0,
    duplicate_count: 0,
  })
})

Deno.test('validateEmailCSV decodes bytes, strips the BOM and keeps going after a malformed row', () => {
  const bytes = new TextEncoder().encode('﻿name,email\r\nAda,ada@example.com\r\nBad "quote,x@example.com\r\nGrace,grace@example.com\r\n')
  const preview = validateEmailCSV(bytes, null)
  assertEquals(preview.rows.map((row) => [row.row_number, row.valid, row.error ?? '']), [
    [2, true, ''],
    [3, false, 'Malformed CSV row'],
    [4, true, ''],
  ])
  assertEquals(preview.valid_count, 2)
  assertEquals(preview.invalid_count, 1)
})

Deno.test('validateEmailCSV uses the name column even when first name exists', () => {
  const preview = validateEmailCSV('name,first name,email\n,Ada,ada@example.com\n', null)
  assertEquals(preview.rows[0].error, 'Missing name')
})

Deno.test('CSVReader follows encoding/csv quoting rules', () => {
  assertEquals(readAll('a,"b,c","d ""e"""\n'), [['a', 'b,c', 'd "e"']])
  assertEquals(readAll('"multi\r\nline",x\n'), [['multi\nline', 'x']])
  assertEquals(readAll('\n\na,b\n\n'), [['a', 'b']])
  assertEquals(readAll('a,b\r'), [['a', 'b']])
  assertEquals(readAll('a,"b"x\nc,d\n'), ['error', ['c', 'd']])
  assertEquals(readAll('"unterminated\nstill\n'), ['error'])
  assertEquals(readAll('a,,\n'), [['a', '', '']])
  assertEquals(readAll(' "a",b\n'), ['error'])
})

Deno.test('trimSpace trims the same characters as strings.TrimSpace', () => {
  assertEquals(trimSpace('\u0085  x \t\r\n'), 'x')
  assertEquals(trimSpace('﻿x'), '﻿x')
})

Deno.test('fileExtension keeps the dot', () => {
  assertEquals(fileExtension('people.CSV'), '.CSV')
  assertEquals(fileExtension('people'), '')
})
