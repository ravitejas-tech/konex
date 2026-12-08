import { assertEquals } from '@std/assert'
import type { ExpleeHotLead } from './client.ts'
import { changedValues, mergeHotLead, messageValues } from './leads.ts'

const hot: ExpleeHotLead = {
  erased: false,
  person_id: 'p1',
  campaign_id: 42,
  name: 'Jane Doe',
  email: 'Jane@Acme.test',
  job_title: 'CTO',
  company_name: 'Acme',
  company_domain: 'acme.test',
  linkedin_url: '',
  country: '',
  phone: '',
  why_hot: "Yes, let's talk\n\nOn 18 Oct 2026, Vera wrote:\n> Hi Jane",
}

Deno.test('a new hot lead is created tagged Hot', () => {
  const merge = mergeHotLead(null, hot)
  assertEquals(merge.created, true)
  assertEquals(merge.alreadyQualified, false)
  assertEquals(merge.values, {
    email: 'jane@acme.test',
    source: 'Explee',
    status: 'replied',
    notes: "Hot lead from Explee (campaign 42).\n\nTheir reply:\nYes, let's talk",
    name: 'Jane Doe',
    company: 'Acme',
    title: 'CTO',
    website: 'https://acme.test',
    explee_person_id: 'p1',
    explee_campaign_id: '42',
    tag: 'Hot',
  })
})

Deno.test('an existing lead keeps what Konex already knows', () => {
  const existing = {
    id: 'l1',
    name: 'Jane',
    email: 'jane@acme.test',
    company: '',
    title: 'Founder',
    phone: '',
    country: '',
    linkedin_url: '',
    website: '',
    tag: 'Warm',
    explee_person_id: '',
    explee_campaign_id: '',
  }
  const merge = mergeHotLead(existing, hot)
  assertEquals(merge.created, false)
  assertEquals(merge.alreadyQualified, true)
  assertEquals(merge.values, { company: 'Acme', website: 'https://acme.test', explee_person_id: 'p1', explee_campaign_id: '42' })

  const synced = { ...existing, ...merge.values }
  assertEquals(mergeHotLead(synced, hot).values, {})
})

Deno.test('an unnamed lead is named after its email and a cold lead turns Hot', () => {
  const merge = mergeHotLead({ id: 'l2', name: '', email: 'jane@acme.test', tag: 'Cold' }, { ...hot, name: ' ' })
  assertEquals(merge.values.name, 'jane@acme.test')
  assertEquals(merge.values.tag, 'Hot')
  assertEquals(merge.alreadyQualified, false)
})

Deno.test('thread messages map onto lead_messages and strip quoted replies', () => {
  const ts = new Date('2026-10-20T12:02:41Z')
  const values = messageValues(
    {
      id: 'm2',
      type: 'reply',
      from_email: 'jane@acme.test',
      to_email: 'v@agency.test',
      subject: 'RE: Modular collections',
      body_text: "Yes, let's talk\n\nFrom: Vera <v@agency.test>\nHi Jane",
      intent: 'hot_lead',
      ts,
    },
    'l1',
  )
  assertEquals(values.body_text, "Yes, let's talk")
  assertEquals(values.sent_at, ts)
  assertEquals(changedValues({ ...values, sent_at: new Date(ts.getTime()) }, values), {})
  assertEquals(changedValues({ ...values, intent: '' }, values), { intent: 'hot_lead' })
  assertEquals('sent_at' in messageValues({ id: 'm3', type: 'sent', from_email: '', to_email: '', subject: '', body_text: 'x', intent: '', ts: null }, 'l1'), false)
})
