import { assertEquals, assertThrows } from '@std/assert'
import { ApiError } from '../http.ts'
import { blockedByGmail, parseAttachmentRefs, storedAttachments } from './attachments.ts'

const owner = '0b8f7b3e-6f0e-4a59-9a43-3c6f4a1e2d10'

Deno.test('parseAttachmentRefs leaves attachments unchanged when the field is missing', () => {
  assertEquals(parseAttachmentRefs(undefined, 'bad'), undefined)
  assertEquals(parseAttachmentRefs(null, 'bad'), undefined)
  assertEquals(parseAttachmentRefs([], 'bad'), [])
})

Deno.test('parseAttachmentRefs cleans names and drops repeated files', () => {
  const path = `${owner}/a/report.pdf`
  assertEquals(
    parseAttachmentRefs([{ path, name: ' Q1\nreport/final.pdf ' }, { path, name: 'again.pdf' }], 'bad'),
    [{ path, name: 'Q1 report_final.pdf' }],
  )
})

Deno.test('parseAttachmentRefs refuses bad input, too many files and files Gmail blocks', () => {
  for (const value of ['x', [1], [{ path: 'a' }], [{ path: '', name: 'a.pdf' }], [{ path: 'a', name: ' ' }]]) {
    assertThrows(() => parseAttachmentRefs(value, 'bad'), ApiError, 'bad')
  }
  const many = Array.from({ length: 11 }, (_, i) => ({ path: `${owner}/${i}/f.pdf`, name: 'f.pdf' }))
  assertThrows(() => parseAttachmentRefs(many, 'bad'), ApiError, 'up to 10 files')
  assertThrows(() => parseAttachmentRefs([{ path: `${owner}/a/setup.EXE`, name: 'setup.EXE' }], 'bad'), ApiError, "Gmail doesn't allow")
})

Deno.test('blockedByGmail checks the last extension only', () => {
  assertEquals([blockedByGmail('run.bat'), blockedByGmail('notes.js.txt'), blockedByGmail('README')], [true, false, false])
})

Deno.test('storedAttachments skips malformed entries', () => {
  assertEquals(storedAttachments('nope'), [])
  assertEquals(
    storedAttachments([{ path: 'p', name: 'n', size: 3, type: 'text/plain' }, { path: 1 }, null, { path: 'q', name: 'm' }]),
    [{ path: 'p', name: 'n', size: 3, type: 'text/plain' }, { path: 'q', name: 'm', size: 0, type: '' }],
  )
})
