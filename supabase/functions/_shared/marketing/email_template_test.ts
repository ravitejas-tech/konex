import { assert, assertEquals, assertStringIncludes, assertThrows } from '@std/assert'
import {
  type AITemplateRequest,
  aiTemplateMessages,
  aiTemplateSenderName,
  decodeAITemplateRequest,
  parseAITemplate,
} from './email_template.ts'

const TEMPLATE_JSON = '{"name":"Follow-up","subject":"Hello","body":"<p>Hi {name}</p>","reply":"Refined the draft."}'

function request(fields: Partial<AITemplateRequest>): AITemplateRequest {
  return decodeAITemplateRequest(fields)
}

Deno.test('parseAITemplate accepts plain, fenced and prefixed JSON', () => {
  for (const content of [TEMPLATE_JSON, '```json\n' + TEMPLATE_JSON + '\n```', 'Here is the template:\n' + TEMPLATE_JSON]) {
    const result = parseAITemplate(content)
    assertEquals(result.name, 'Follow-up')
    assertEquals(result.reply, 'Refined the draft.')
  }
})

Deno.test('parseAITemplate rejects empty, mistyped and incomplete templates', () => {
  for (const content of ['', '{}', '{"name":42}', '{"name":"n","subject":"s","body":" "}']) {
    assertThrows(() => parseAITemplate(content))
  }
})

Deno.test('parseAITemplate returns a null reply when the model leaves it out', () => {
  const result = parseAITemplate('{"name":"n","subject":"s","body":"b"}')
  assertEquals(result, { name: 'n', subject: 's', body: 'b', reply: null })
})

Deno.test('the request decoder rejects wrongly typed fields like Go did', () => {
  assertThrows(() => decodeAITemplateRequest({ prompt: 'Write', lead_id: 123 }))
  assertThrows(() => decodeAITemplateRequest([]))
  assertEquals(decodeAITemplateRequest(null).prompt, '')
  assertEquals(decodeAITemplateRequest({ prompt: 'Write', history: null }).history, [])
})

Deno.test('the prompt keeps history order, editor content, context and sign-off rules', () => {
  const input = request({
    prompt: 'Make the CTA shorter',
    current_subject: 'Existing subject',
    current_body: '<p>Existing body</p>',
    history: [{ role: 'user', content: 'Original request' }, { role: 'assistant', content: 'Original draft' }, { role: 'user', content: '' }],
  })
  const context = {
    lead: { name: 'Jane Doe', company: 'Acme', notes: 'Needs onboarding' },
    campaign: { objective: 'Book a demo', purpose: 'Launch', expected_outputs: 'Meetings' },
  }
  const messages = aiTemplateMessages(input, context, 'Priya Shah', '### Voice (voice)\nNo exclamation marks.')
  assertEquals(messages.length, 4)
  assertEquals(messages[1].content, 'Original request')
  assertEquals(messages[2].content, 'Original draft')
  for (const want of ['Make the CTA shorter', 'Existing subject', '<p>Existing body</p>', 'Jane Doe', 'Needs onboarding', 'Book a demo', 'Launch', 'Meetings', 'FULL updated template']) {
    assertStringIncludes(messages[3].content, want)
  }
  assertStringIncludes(messages[0].content, 'specific lead IS linked')
  assertStringIncludes(messages[0].content, 'No exclamation marks.')
  assertStringIncludes(messages[0].content, 'Sign off with exactly that name')
  assertStringIncludes(messages[0].content, 'Priya Shah')

  const reusable = aiTemplateMessages(request({ prompt: 'Write an intro' }), {}, 'Priya Shah', '')
  for (const token of ['{name}', '{company}', '{title}', '{industry}', 'Priya Shah', 'REUSABLE TEMPLATE']) {
    assertStringIncludes(reusable[0].content, token)
  }
  assert(!reusable[0].content.includes('KNOWLEDGE BASE'), 'knowledge belongs in the prompt only when it has entries')

  const anonymous = aiTemplateMessages(request({ prompt: 'Write an intro' }), {}, '', '')
  assertStringIncludes(anonymous[0].content, 'Sign off with {sender_name}')
})

Deno.test('the knowledge section describes the sender company', () => {
  const system = aiTemplateMessages(request({ prompt: 'Write' }), {}, '', 'knowledge')[0].content
  assertStringIncludes(system, "the truth about the sender's company:")
  assertStringIncludes(system, 'Konex')
})

Deno.test('the sender name falls back to the username', () => {
  assertEquals(aiTemplateSenderName({ name: '  Priya Shah ', username: 'priya' }), 'Priya Shah')
  assertEquals(aiTemplateSenderName({ name: ' ', username: ' priya ' }), 'priya')
  assertEquals(aiTemplateSenderName(null), '')
})
