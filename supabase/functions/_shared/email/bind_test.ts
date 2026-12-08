import { assertEquals, assertThrows } from '@std/assert'
import { ApiError } from '../http.ts'
import { fields } from './bind.ts'
import { isMultipartForm } from './upload.ts'

Deno.test('fields reads typed values and treats null as absent', () => {
  const input = fields({ name: 'Ada', size: 5, on: true, ids: ['a', null], gone: null }, 'Invalid.')
  assertEquals(input.string('name'), 'Ada')
  assertEquals(input.string('missing'), '')
  assertEquals(input.optionalString('gone'), null)
  assertEquals(input.int('size'), 5)
  assertEquals(input.int('missing'), null)
  assertEquals(input.bool('on'), true)
  assertEquals(input.strings('ids'), ['a', ''])
  assertEquals(input.strings('missing'), [])
})

Deno.test('fields rejects values of the wrong type with the route message', () => {
  const input = fields({ name: 1, size: 1.5, on: 'yes', ids: 'a' }, 'Invalid email blast.')
  for (const read of [() => input.string('name'), () => input.int('size'), () => input.bool('on'), () => input.strings('ids')]) {
    const err = assertThrows(read, ApiError)
    assertEquals([err.status, err.message], [400, 'Invalid email blast.'])
  }
})

Deno.test('isMultipartForm requires a boundary', () => {
  assertEquals(isMultipartForm('multipart/form-data; boundary=----x'), true)
  assertEquals(isMultipartForm('Multipart/Form-Data; boundary="a=b"'), true)
  assertEquals(isMultipartForm('multipart/form-data'), false)
  assertEquals(isMultipartForm('application/json'), false)
})
