import { assert, assertEquals } from '@std/assert'
import { renderBrandKnowledge } from './knowledge.ts'

const records = [
  { title: 'Short subjects get replies', category: 'learned', content: 'Three-word subjects got the most replies.', bucket: 'email_templates' },
  { title: 'Offer', category: 'offerings', content: 'Acme builds widgets.', bucket: 'campaigns' },
  { title: 'Legacy', category: 'business', content: 'Saved before buckets existed.', bucket: '' },
]

Deno.test('knowledge is grouped by bucket, campaigns first by default', () => {
  const knowledge = renderBrandKnowledge(records)
  const campaignAt = knowledge.indexOf('## Campaign knowledge\n')
  const emailAt = knowledge.indexOf('## Email template knowledge\n')
  assert(campaignAt === 0 && emailAt > campaignAt, knowledge)
  assert(knowledge.indexOf('Short subjects get replies') > emailAt)
  assert(knowledge.indexOf('### Legacy (business)\nSaved before buckets existed.') < emailAt, 'unbucketed entries belong to campaigns')
  assert(!knowledge.includes('(primary)'))
})

Deno.test('a primary bucket comes first and the others are background', () => {
  const knowledge = renderBrandKnowledge(records, 'email_templates')
  assert(knowledge.startsWith('## Email template knowledge (primary)\n\n### Short subjects get replies (learned)\n'))
  assert(knowledge.includes('## Campaign knowledge (background)'))
  assert(!knowledge.endsWith('\n'))
})

Deno.test('no entries render as an empty string', () => {
  assertEquals(renderBrandKnowledge([]), '')
  assertEquals(renderBrandKnowledge([], 'campaigns'), '')
})
