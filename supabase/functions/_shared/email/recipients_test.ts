import { assertEquals, assertThrows } from '@std/assert'
import { ApiError } from '../http.ts'
import { chunks, containsPattern, dedupeByEmail, orderByIds, parseRecipientSelection } from './recipients.ts'

const A = '0b8f7b3e-6f0e-4a59-9a43-3c6f4a1e2d10'
const B = '1c9f8c4f-7f1f-4b6a-8b54-4d7f5b2f3e21'

Deno.test('parseRecipientSelection reads all + search, or a deduplicated id list', () => {
  assertEquals(parseRecipientSelection({ all: true, search: '  acme ' }, 'Invalid.'), { all: true, search: 'acme' })
  assertEquals(parseRecipientSelection({ all: true, lead_ids: [A] }, 'Invalid.'), { all: true, search: '' })
  assertEquals(parseRecipientSelection({ lead_ids: [A, B, A.toUpperCase()] }, 'Invalid.'), { all: false, ids: [A, B] })
  assertEquals(parseRecipientSelection({ all: false, lead_ids: [] }, 'Invalid.'), { all: false, ids: [] })
})

Deno.test('parseRecipientSelection rejects missing or malformed ids', () => {
  assertEquals(parseRecipientSelection({}, 'Invalid.'), 'Choose contacts with lead_ids, or set all to true.')
  assertEquals(parseRecipientSelection({ all: false }, 'Invalid.'), 'Choose contacts with lead_ids, or set all to true.')
  assertEquals(parseRecipientSelection({ lead_ids: [A, 'nope'] }, 'Invalid.'), 'lead_ids must contain contact ids.')
  assertEquals(parseRecipientSelection({ lead_ids: [null] }, 'Invalid.'), 'lead_ids must contain contact ids.')
  for (const body of [{ lead_ids: A }, { lead_ids: [1] }, { all: 'yes' }, { all: true, search: 3 }]) {
    const err = assertThrows(() => parseRecipientSelection(body, 'Invalid.'), ApiError)
    assertEquals([err.status, err.message], [400, 'Invalid.'])
  }
})

Deno.test('containsPattern escapes LIKE wildcards', () => {
  assertEquals(containsPattern('acme'), '%acme%')
  assertEquals(containsPattern('50%_off\\'), '%50\\%\\_off\\\\%')
})

Deno.test('dedupeByEmail keeps the first row per address, ignoring case and blanks', () => {
  const rows = [
    { id: '1', email: 'Ada@Example.com' },
    { id: '2', email: 'bob@example.com' },
    { id: '3', email: ' ada@example.com ' },
    { id: '4', email: '' },
    { id: '5', email: 'BOB@example.com' },
  ]
  assertEquals(dedupeByEmail(rows).map((row) => row.id), ['1', '2'])
})

Deno.test('orderByIds follows the requested order', () => {
  const rows = [{ id: B }, { id: A }]
  assertEquals(orderByIds(rows, [A, B]).map((row) => row.id), [A, B])
})

Deno.test('chunks splits into fixed-size slices', () => {
  assertEquals(chunks([1, 2, 3, 4, 5], 2), [[1, 2], [3, 4], [5]])
  assertEquals(chunks([], 2), [])
})
