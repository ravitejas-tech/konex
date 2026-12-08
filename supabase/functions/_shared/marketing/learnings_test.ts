import { assert, assertEquals, assertStringIncludes, assertThrows } from '@std/assert'
import { cleanLearningEntry, learningDraftMessages, parseLearningEntries } from './learnings.ts'

Deno.test('learning entries are cleaned and invalid ones dropped', () => {
  const content = '```json\n{"entries":[' +
    '{"title":" Kiosk demos convert ","category":"PROOF","content":"Retail leads asked for demos."},' +
    '{"title":"Odd","category":"made-up","content":"Falls back to learned."},' +
    '{"title":"","category":"learned","content":"no title"}]}\n```'
  const entries = parseLearningEntries(content)
  assertEquals(entries.length, 2)
  assertEquals(entries[0], { title: 'Kiosk demos convert', category: 'proof', content: 'Retail leads asked for demos.' })
  assertEquals(entries[1].category, 'learned')
})

Deno.test('an empty list parses cleanly and invalid JSON is an error', () => {
  assertEquals(parseLearningEntries('{"entries": []}'), [])
  assertThrows(() => parseLearningEntries('not json'))
  assertThrows(() => parseLearningEntries('{"entries": "none"}'))
})

Deno.test('titles and content are limited by their UTF-8 size', () => {
  assertEquals(cleanLearningEntry({ title: 'x'.repeat(200), category: 'rules', content: 'c' })?.title.length, 200)
  assertEquals(cleanLearningEntry({ title: 'é'.repeat(101), category: 'rules', content: 'c' }), null)
  assertEquals(cleanLearningEntry({ title: 't', category: 'rules', content: 'x'.repeat(20_001) }), null)
})

Deno.test('the draft prompt is tailored to the source', () => {
  const messages = learningDraftMessages('email template', { subject: 'Quick question' }, '  Two replies from furniture brands ', '')
  assertStringIncludes(messages[0].content, 'future email templates')
  assertStringIncludes(messages[0].content, 'subject line')
  assert(messages[1].content.startsWith('Email template:\n'))
  assertStringIncludes(messages[1].content, 'Quick question')
  assert(messages[1].content.endsWith('How it went:\nTwo replies from furniture brands'))
  assert(!messages[0].content.includes('EXISTING KNOWLEDGE'))

  const campaign = learningDraftMessages('campaign', { name: 'Acme launch' }, 'Twelve demo requests from retail.', '### Offer (offerings)\nWidgets.')
  assertStringIncludes(campaign[0].content, 'future campaigns (an audience that responded')
  assertStringIncludes(campaign[0].content, '=== EXISTING KNOWLEDGE ===\n### Offer (offerings)\nWidgets.\n=== END EXISTING KNOWLEDGE ===')
  assert(campaign[1].content.startsWith('Campaign:\n'))
})
