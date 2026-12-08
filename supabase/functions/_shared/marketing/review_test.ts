import { assert, assertEquals, assertThrows } from '@std/assert'
import { pbDate } from '../format.ts'
import {
  allowedFrom,
  decodePostReviewRequest,
  isLiveURL,
  nextEntryStatus,
  noChangeMessage,
  parseDateTime,
  postActionChanges,
} from './review.ts'

const now = new Date('2026-11-01T10:00:00Z')

Deno.test('each action moves a post only from its allowed stages', () => {
  assertEquals(allowedFrom('submit'), ['draft', 'rejected'])
  assertEquals(allowedFrom('publish'), ['approved', 'scheduled'])
  assert(!allowedFrom('publish')!.includes('in_review'), 'publishing skips approval')
  assertEquals(allowedFrom('reopen')?.includes('published'), false)
  assertEquals(allowedFrom('constructor'), null)
  assertEquals(allowedFrom(''), null)
})

Deno.test('actions record who did what and when', () => {
  assertEquals(postActionChanges('approve', 'approver', '', null, '', now), {
    status: 'approved',
    approved_by: 'approver',
    approved_at: now,
    review_note: '',
  })
  assertEquals(postActionChanges('reject', 'approver', 'too salesy', null, '', now), {
    status: 'rejected',
    review_note: 'too salesy',
    scheduled_at: null,
    approved_by: '',
    approved_at: null,
  })
  assertEquals(postActionChanges('reopen', 'u', '', null, '', now), { status: 'in_review', approved_by: '', approved_at: null })
  const at = new Date('2026-11-03T09:30:00Z')
  assertEquals(postActionChanges('schedule', 'u', '', at, '', now), { status: 'scheduled', scheduled_at: at })
  assertEquals(postActionChanges('unschedule', 'u', '', null, '', now), { status: 'approved', scheduled_at: null })
  assertEquals(postActionChanges('publish', 'publisher', '', null, 'https://www.linkedin.com/feed/update/1', now), {
    status: 'published',
    published_at: now,
    published_by: 'publisher',
    published_url: 'https://www.linkedin.com/feed/update/1',
  })
})

Deno.test('an entry follows its posts', () => {
  assertEquals(nextEntryStatus('in_progress', ['scheduled', 'draft']), 'in_progress')
  assertEquals(nextEntryStatus('scheduled', ['scheduled', 'rejected']), 'in_progress')
  assertEquals(nextEntryStatus('in_progress', ['scheduled', 'published']), 'scheduled')
  assertEquals(nextEntryStatus('scheduled', ['published']), 'published')
  assertEquals(nextEntryStatus('planned', ['approved']), 'planned')
  assertEquals(nextEntryStatus('published', []), 'published')
})

Deno.test('nothing-changed messages name the post status', () => {
  assertEquals(noChangeMessage('submit', [{ status: 'in_review' }]), 'A post that is in review cannot be submitted for approval.')
  assertEquals(noChangeMessage('publish', [{ status: 'published' }, { status: 'draft' }]), 'Nothing was marked as published.')
})

Deno.test('schedule times parse like PocketBase dates', () => {
  assertEquals(pbDate(parseDateTime('2026-11-03T09:30:00Z')), '2026-11-03 09:30:00.000Z')
  assertEquals(pbDate(parseDateTime('2026-11-03T09:30:00.123456Z')), '2026-11-03 09:30:00.123Z')
  assertEquals(pbDate(parseDateTime('2026-11-03 09:30:00.000Z')), '2026-11-03 09:30:00.000Z')
  assertEquals(pbDate(parseDateTime('2026-11-03T11:30:00+02:00')), '2026-11-03 09:30:00.000Z')
  assertEquals(pbDate(parseDateTime('2026-11-03')), '2026-11-03 00:00:00.000Z')
  assertEquals(pbDate(parseDateTime('Tue, 03 Nov 2026 09:30:00 GMT')), '2026-11-03 09:30:00.000Z')
  for (const bad of ['', 'soon', '2026-13-01', '2026-02-30T00:00:00Z', '0001-01-01 00:00:00.000Z', '12345']) {
    assertEquals(parseDateTime(bad), null, bad)
  }
})

Deno.test('live links must be full http(s) URLs', () => {
  assert(isLiveURL('https://www.linkedin.com/feed/update/1'))
  assert(isLiveURL('HTTP://example.com/a?b=c'))
  for (const bad of ['javascript:alert(1)', 'https://', 'https:/example.com', 'ftp://example.com', '/relative', 'https://exa mple.com', 'https://a.com/\tb']) {
    assert(!isLiveURL(bad), bad)
  }
})

Deno.test('the review request decoder follows Go typing', () => {
  assertEquals(decodePostReviewRequest({ action: 'approve' }).post_ids, [])
  assertThrows(() => decodePostReviewRequest({ post_ids: 'a' }))
  assertThrows(() => decodePostReviewRequest({ post_ids: [1] }))
})
