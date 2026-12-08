import { assertEquals, assertThrows } from '@std/assert'
import { asBody, bindArray, BindError, bindBoolPtr, bindIntPtr, bindString, bindStringPtr } from './bind.ts'

Deno.test('asBody accepts objects and null only', () => {
  assertEquals(asBody(null), {})
  assertEquals(asBody({ a: 1 }), { a: 1 })
  assertThrows(() => asBody([]), BindError)
  assertThrows(() => asBody('text'), BindError)
})

Deno.test('struct fields bind by name, case-insensitively, with strict types', () => {
  const body = { Title: 'Call', due_date: null, is_done: true, win_probability: 30 }
  assertEquals(bindString(body, 'title'), 'Call')
  assertEquals(bindStringPtr(body, 'due_date'), undefined)
  assertEquals(bindString(body, 'missing'), '')
  assertEquals(bindBoolPtr(body, 'is_done'), true)
  assertEquals(bindIntPtr(body, 'win_probability'), 30)
  assertThrows(() => bindIntPtr({ win_probability: 10.5 }, 'win_probability'), BindError)
  assertThrows(() => bindString({ title: 5 }, 'title'), BindError)
  assertThrows(() => bindBoolPtr({ is_done: 'yes' }, 'is_done'), BindError)
  assertEquals(bindArray({}, 'answers'), [])
  assertThrows(() => bindArray({ answers: {} }, 'answers'), BindError)
})
