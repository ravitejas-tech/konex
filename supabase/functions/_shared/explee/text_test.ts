import { assertEquals } from '@std/assert'
import { expleeLeadNote, stripQuotedReply } from './text.ts'

Deno.test('stripQuotedReply drops the quoted thread', () => {
  const cases: [string, string][] = [
    ['Sure, Tuesday works\n\nOn Mon, 20 Oct 2026, Vera <v@x.test> wrote:\n> hi', 'Sure, Tuesday works'],
    ['Please elaborate?\n\nFrom: Vera Klein <v@x.test>\nSent: Sunday', 'Please elaborate?'],
    ['Thanks\n\nOn Mon, 20 Oct 2026 at 12:41, Vera Klein <\nv@x.test> wrote:\n\nHi', 'Thanks'],
    ['Just the reply', 'Just the reply'],
    ['Sounds good\n-----Original Message-----\nold', 'Sounds good'],
    ['> only quoted', ''],
  ]
  for (const [input, want] of cases) assertEquals(stripQuotedReply(input), want, JSON.stringify(input))
})

Deno.test('lead note keeps only the reply that made the lead hot', () => {
  assertEquals(
    expleeLeadNote({ campaign_id: 42, why_hot: "Yes, let's talk\n\nOn 18 Oct 2026, Vera wrote:\n> Hi Jane" }),
    "Hot lead from Explee (campaign 42).\n\nTheir reply:\nYes, let's talk",
  )
  assertEquals(expleeLeadNote({ campaign_id: 7, why_hot: '' }), 'Hot lead from Explee (campaign 7).')
})
