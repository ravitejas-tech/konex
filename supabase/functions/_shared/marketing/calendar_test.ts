import { assert, assertEquals, assertStringIncludes, assertThrows } from '@std/assert'
import {
  calendarDraftMessages,
  calendarTarget,
  type CalendarEntryDraft,
  cleanCalendarEntries,
  decodeCalendarEntry,
  parseCalendarEntries,
  parseDateOnly,
  slugify,
} from './calendar.ts'
import { parseWorkflowState } from './workflow.ts'

const campaign = { start_date: '2026-11-01', end_date: '2026-12-31' }

function entry(fields: Record<string, unknown>): CalendarEntryDraft {
  return decodeCalendarEntry(fields)
}

Deno.test('cleanCalendarEntries enforces the approved plan', () => {
  const channels = [
    { platform: 'linkedin', audience: '', angle: '', formats: ['post', 'carousel'] },
    { platform: 'x', audience: '', angle: '', formats: ['thread'] },
  ]
  const entries = [
    entry({
      title: 'Kiosk demo',
      publish_date: '2026-11-10',
      posts: [
        { platform: 'LinkedIn', format: 'reel', copy: ' Book a consultation. ' },
        { platform: 'linkedin', format: 'post', copy: 'duplicate platform' },
        { platform: 'instagram', format: 'post', copy: 'platform not approved' },
        { platform: 'x', format: 'thread', copy: '' },
      ],
    }),
    entry({ title: 'Outside dates', publish_date: '2027-03-01', posts: [{ platform: 'x', copy: 'late' }] }),
    entry({ title: 'No posts left', publish_date: '2026-11-12', posts: [{ platform: 'instagram', copy: 'x' }] }),
    entry({ title: 'Bad date', publish_date: 'next week', posts: [{ platform: 'x', copy: 'x' }] }),
  ]
  const got = cleanCalendarEntries(entries, channels, campaign)
  assertEquals(got.length, 1)
  assertEquals(got[0].title, 'Kiosk demo')
  assertEquals(got[0].posts, [{ platform: 'linkedin', format: 'post', copy: 'Book a consultation.', visual_brief: '', hashtags: '' }])
})

Deno.test('without a date range every valid date is kept and the format defaults to post', () => {
  const got = cleanCalendarEntries(
    [entry({ title: 't', publish_date: '2026-05-05', posts: [{ platform: 'x', copy: 'c' }] })],
    [{ platform: 'x', audience: '', angle: '', formats: [] }],
    { start_date: '', end_date: '' },
  )
  assertEquals(got.length, 1)
  assertEquals(got[0].posts[0].format, 'post')
})

Deno.test('at most 20 entries are kept and long fields are trimmed to size', () => {
  const channels = [{ platform: 'x', audience: '', angle: '', formats: ['thread'] }]
  const many = Array.from({ length: 25 }, (_, i) =>
    entry({ title: `t${i}`, publish_date: '2026-11-02', posts: [{ platform: 'x', copy: 'c', visual_brief: 'v'.repeat(6000), hashtags: '#a'.repeat(600) }] }))
  const got = cleanCalendarEntries(many, channels, campaign)
  assertEquals(got.length, 20)
  assertEquals(got[0].posts[0].visual_brief.length, 5000)
  assertEquals(got[0].posts[0].hashtags.length, 1000)
})

Deno.test('parseCalendarEntries rejects empty and invalid results', () => {
  assertThrows(() => parseCalendarEntries('{"entries":[]}', [{ platform: 'x', audience: '', angle: '', formats: [] }], campaign))
  assertThrows(() => parseCalendarEntries('nope', [], campaign))
  const entries = parseCalendarEntries(
    '```json\n{"entries":[{"title":"a","publish_date":"2026-11-02","posts":[{"platform":"x","copy":"c"}]}]}\n```',
    [{ platform: 'x', audience: '', angle: '', formats: [] }],
    campaign,
  )
  assertEquals(entries.length, 1)
})

Deno.test('slugify and strict dates', () => {
  assertEquals(slugify(' Retail Kiosk & 3D! '), 'retail_kiosk_3d')
  assertEquals(parseDateOnly('2026-02-29'), null)
  assertEquals(parseDateOnly('2026-2-01'), null)
  assertEquals(parseDateOnly('2028-02-29'), Date.UTC(2028, 1, 29))
})

Deno.test('the calendar size follows the campaign length', () => {
  assertEquals(calendarTarget({ start_date: '', end_date: '' }), 8)
  assertEquals(calendarTarget({ start_date: '2026-11-01', end_date: '2026-11-05' }), 4)
  assertEquals(calendarTarget({ start_date: '2026-11-01', end_date: '2026-12-11' }), 10)
  assertEquals(calendarTarget(campaign), 12)
  assertEquals(calendarTarget({ start_date: '2026-12-31', end_date: '2026-11-01' }), 8)
})

Deno.test('the draft prompt names the company from the knowledge and carries the plan', () => {
  const workflow = parseWorkflowState({
    channels: [{ platform: 'linkedin', audience: 'Buyers', angle: 'Proof', formats: ['post'] }],
    suggestions: { summary: 's', timeline: [{ period: 'November', title: 'Capture demand' }], themes: [{ title: 'Widgets' }], cadence: 'Weekly' },
  })
  const [system, user] = calendarDraftMessages({ name: 'Acme launch' }, workflow, ' fewer posts ', 6, '### Offer (offerings)\nAcme builds widgets.', false)
  assert(system.content.startsWith('You are the campaign manager for the company described in the BUSINESS KNOWLEDGE.'))
  assertStringIncludes(system.content, 'About 6 entries.')
  assertStringIncludes(system.content, "in the company's voice")
  assertStringIncludes(system.content, '=== BUSINESS KNOWLEDGE ===\n### Offer (offerings)\nAcme builds widgets.\n=== END BUSINESS KNOWLEDGE ===')
  for (const want of ['Acme launch', 'Capture demand', 'Widgets', 'Weekly', 'Buyers']) assertStringIncludes(user.content, want)
  assert(user.content.endsWith('The user asked for changes to the previous draft: fewer posts'))

  const bare = calendarDraftMessages({}, workflow, '', 8, '', false)[0].content
  assert(bare.startsWith('You are the campaign manager for the company. '))
  assert(!bare.includes('=== BUSINESS KNOWLEDGE ==='))
  const skill = calendarDraftMessages({}, workflow, '', 8, '', true)[0].content
  assert(skill.startsWith('You are the campaign manager for the company described in the BUSINESS KNOWLEDGE.'))
  assertStringIncludes(skill, 'Use the campaign-manager skill')
})

Deno.test('a workflow of the wrong shape counts as no progress', () => {
  assertEquals(parseWorkflowState(null), { suggestions: null, channels: [], calendar: null })
  assertEquals(parseWorkflowState({ channels: 'linkedin' }), { suggestions: null, channels: [], calendar: null })
  assertEquals(parseWorkflowState({ calendar: { entry_ids: ['a'], post_count: 1.5 } }).calendar, null)
  const state = parseWorkflowState({ calendar: { entry_ids: ['a'], post_count: 2, created_at: 'now' }, extra: true })
  assertEquals(state.calendar, { entry_ids: ['a'], post_count: 2, created_at: 'now' })
})
