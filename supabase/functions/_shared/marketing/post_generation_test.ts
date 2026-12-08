import { assert, assertEquals, assertStringIncludes, assertThrows } from '@std/assert'
import { parsePostGeneration, postGenerationMessages } from './post_generation.ts'

Deno.test('parsePostGeneration trims the copy and rejects empty posts', () => {
  const result = parsePostGeneration('```json\n{"copy":" New copy ","visual_brief":"render","hashtags":"#3d","summary":"tightened"}\n```')
  assertEquals(result, { copy: 'New copy', visual_brief: 'render', hashtags: '#3d', summary: 'tightened' })
  assertThrows(() => parsePostGeneration('{"copy":"  "}'))
  assertThrows(() => parsePostGeneration('{"copy":["a"]}'))
  assertThrows(() => parsePostGeneration('no json'))
})

Deno.test('the rewrite prompt carries the post, feedback and instruction', () => {
  const context = {
    post: { platform: 'linkedin', current_copy: 'Old copy' },
    reviewer_feedback: 'Too salesy',
    entry: { title: 'Acme launch' },
  }
  const [system, user] = postGenerationMessages(context, ' Shorter please ', '', false)
  assert(system.content.startsWith('You are the campaign manager for the company. Rewrite ONE social media post'))
  assertStringIncludes(system.content, "Customer industries are not the company's products.")
  assert(user.content.startsWith('Post to rewrite:\n{\n  "entry"'), 'context keys are sorted like Go maps')
  for (const want of ['Old copy', 'Too salesy', 'Acme launch']) assertStringIncludes(user.content, want)
  assert(user.content.endsWith('Instruction from the user: Shorter please'))
})
