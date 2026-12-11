import { assertEquals, assertThrows } from '@std/assert'
import { ApiError } from '../http.ts'
import {
  batchEnd,
  campaignFields,
  emailBlastLeadOutput,
  emailBlastOutput,
  type EmailBlastRow,
  emailBlastSendValidation,
  pauseValidation,
  recipientVariables,
  resumeValidation,
} from './blasts.ts'

Deno.test('emailBlastSendValidation preserves the workflow rules', () => {
  const completed = 'Campaign already completed. Retry its failed recipients or create a new campaign.'
  const paused = 'Campaign is paused. Resume it to continue sending.'
  const cases: [string, string, boolean, boolean, number, number, string][] = [
    ['draft send', 'draft', false, false, 1, 0, ''],
    ['dry run of completed campaign', 'completed', true, false, 1, 0, ''],
    ['failed campaign can be sent again', 'failed', false, false, 3, 1, ''],
    ['already sending', 'sending', false, false, 1, 0, 'Campaign is already sending.'],
    ['paused needs resume', 'paused', false, false, 1, 0, paused],
    ['paused cannot be dry run', 'paused', true, false, 1, 0, paused],
    ['completed needs a retry or a new campaign', 'completed', false, false, 1, 1, completed],
    ['empty recipient list', 'draft', false, false, 0, 0, 'No recipients attached to this campaign.'],
  ]
  for (const [name, status, dryRun, rerun, count, failed, expected] of cases) {
    assertEquals(emailBlastSendValidation(status, dryRun, rerun, count, failed), expected, name)
  }
})

Deno.test('rerun retries failed recipients of completed or failed campaigns only', () => {
  const cases: [string, string, number, string][] = [
    ['completed with failures', 'completed', 2, ''],
    ['failed with failures', 'failed', 1, ''],
    ['completed without failures', 'completed', 0, 'Nothing to retry.'],
    ['failed without failures', 'failed', 0, 'Nothing to retry.'],
    ['draft', 'draft', 1, 'Nothing to retry.'],
    ['sending', 'sending', 1, 'Campaign is already sending.'],
    ['paused', 'paused', 1, 'Campaign is paused. Resume it to continue sending.'],
  ]
  for (const [name, status, failed, expected] of cases) {
    assertEquals(emailBlastSendValidation(status, false, true, 5, failed), expected, name)
  }
})

Deno.test('only a sending campaign can be paused and only a paused one resumed', () => {
  for (const status of ['draft', 'sending', 'paused', 'completed', 'failed']) {
    assertEquals(pauseValidation(status) === '', status === 'sending', `pause from ${status}`)
    assertEquals(resumeValidation(status) === '', status === 'paused', `resume from ${status}`)
  }
})

Deno.test('campaignFields requires the core fields when creating and applies defaults', () => {
  const sender = '0b8f7b3e-6f0e-4a59-9a43-3c6f4a1e2d10'
  assertEquals(campaignFields({ name: ' Launch ', subject: ' Hi {name} ', body_html: '<p>Hi</p>', sender_account_id: sender }, true), {
    name: 'Launch',
    subject: 'Hi {name}',
    body_html: '<p>Hi</p>',
    body_text: '',
    sender_account_id: sender,
    batch_size: 100,
    delay_between_batches: 20,
  })
  const missing = assertThrows(() => campaignFields({ name: 'Launch', subject: 'Hi', body_html: '' }, true), ApiError)
  assertEquals([missing.status, missing.message], [400, 'Name, subject, body, and sender account are required.'])
})

Deno.test('campaignFields for an edit keeps only the given fields and validates them like create', () => {
  assertEquals(campaignFields({ subject: 'New', batch_size: 50 }, false), { subject: 'New', batch_size: 50 })
  assertEquals(campaignFields({}, false), {})
  const cases: [Record<string, unknown>, string][] = [
    [{ name: '  ' }, 'Name, subject, body, and sender account are required.'],
    [{ body_html: '' }, 'Name, subject, body, and sender account are required.'],
    [{ batch_size: 0 }, 'Batch size must be between 1 and 1000.'],
    [{ batch_size: 1001 }, 'Batch size must be between 1 and 1000.'],
    [{ delay_between_batches: -1 }, 'Batch delay must be between 0 and 86400 seconds.'],
    [{ subject: 5 }, 'Invalid campaign update.'],
    [{ batch_size: 2.5 }, 'Invalid campaign update.'],
  ]
  for (const [body, message] of cases) {
    const err = assertThrows(() => campaignFields(body, false), ApiError)
    assertEquals([err.status, err.message], [400, message], JSON.stringify(body))
  }
})

const blast: EmailBlastRow = {
  id: '0b8f7b3e-6f0e-4a59-9a43-3c6f4a1e2d10',
  name: 'Launch',
  subject: 'Hello {name}',
  body_html: '<p>Hi</p>',
  body_text: '',
  sender_name: 'Acme',
  sender_email: 'team@example.com',
  sender_account: null,
  batch_size: 0,
  delay_between_batches: 0,
  status: 'draft',
  total_recipients: 3,
  total_sent: 0,
  total_failed: 0,
  created_by: '',
  created: new Date('2026-12-08T10:00:00.123Z'),
  sent_at: '',
  error_message: '',
  status_changed_at: null,
}

Deno.test('emailBlastOutput applies defaults and omits empty optional fields', () => {
  assertEquals(emailBlastOutput(blast), {
    id: blast.id,
    name: 'Launch',
    subject: 'Hello {name}',
    body_html: '<p>Hi</p>',
    body_text: '',
    sender_name: 'Acme',
    sender_email: 'team@example.com',
    batch_size: 100,
    delay_between_batches: 0,
    status: 'draft',
    total_recipients: 3,
    total_sent: 0,
    total_failed: 0,
    created: '2026-12-08 10:00:00.123Z',
    attachments: [],
  })
  const failed = emailBlastOutput({
    ...blast,
    sender_account: 'abc',
    batch_size: 25,
    created_by: 'ada',
    status: 'failed',
    sent_at: '2026-12-08T11:00:00Z',
    error_message: 'boom',
    status_changed_at: new Date('2026-12-08T11:05:00Z'),
  })
  assertEquals(
    [failed.sender_account_id, failed.batch_size, failed.created_by, failed.sent_at, failed.error_message, failed.status_changed_at],
    ['abc', 25, 'ada', '2026-12-08T11:00:00Z', 'boom', '2026-12-08 11:05:00.000Z'],
  )
})

Deno.test('emailBlastLeadOutput omits empty error and timestamps', () => {
  const row = {
    id: 'r1',
    name: 'Ada',
    email: 'ada@example.com',
    sent: false,
    failed: false,
    error_message: '',
    sent_at: '',
    failed_at: null,
    lead: null,
  }
  assertEquals(emailBlastLeadOutput(row), { id: 'r1', name: 'Ada', email: 'ada@example.com', sent: false, failed: false })
  const failed = emailBlastLeadOutput({ ...row, failed: true, error_message: 'boom', failed_at: new Date('2026-12-08T10:00:00Z'), lead: 'l1' })
  assertEquals([failed.error_message, failed.failed_at, failed.lead_id], ['boom', '2026-12-08 10:00:00.000Z', 'l1'])
})

Deno.test('recipientVariables are name, email, phone and company, preferring the recipient copy', () => {
  assertEquals(recipientVariables({ name: 'Ada', email: 'ada@example.com' }, null), {
    name: 'Ada',
    email: 'ada@example.com',
    phone: '',
    company: '',
  })
  const vars = recipientVariables(
    { name: '', email: 'ada@example.com' },
    { name: 'Ada Lovelace', email: 'x@example.com', phone: '+44 1', company: 'Acme' },
  )
  assertEquals(vars, { name: 'Ada Lovelace', email: 'ada@example.com', phone: '+44 1', company: 'Acme' })
})

Deno.test('batchEnd splits recipients into fixed batches', () => {
  assertEquals(batchEnd(0, 100, 250), 100)
  assertEquals(batchEnd(37, 100, 250), 100)
  assertEquals(batchEnd(100, 100, 250), 200)
  assertEquals(batchEnd(200, 100, 250), 250)
})
