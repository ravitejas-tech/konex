import { assertEquals } from '@std/assert'
import {
  batchEnd,
  emailBlastLeadOutput,
  emailBlastOutput,
  type EmailBlastRow,
  emailBlastSendValidation,
  recipientVariables,
} from './blasts.ts'

Deno.test('emailBlastSendValidation preserves the workflow rules', () => {
  const cases: [string, string, boolean, boolean, number, string][] = [
    ['draft send', 'draft', false, false, 1, ''],
    ['dry run of completed campaign', 'completed', true, false, 1, ''],
    ['explicit rerun', 'completed', false, true, 1, ''],
    ['failed blast can be sent again', 'failed', false, false, 1, ''],
    ['already sending', 'sending', false, false, 1, 'Email blast is already sending.'],
    [
      'completed requires rerun',
      'completed',
      false,
      false,
      1,
      'Email blast already completed. Rerun it to send to everyone again, or create a new blast.',
    ],
    ['empty recipient list', 'draft', false, false, 0, 'No recipients attached to this email blast.'],
  ]
  for (const [name, status, dryRun, rerun, count, expected] of cases) {
    assertEquals(emailBlastSendValidation(status, dryRun, rerun, count), expected, name)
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
  error_message: 'ignored',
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
  })
  const sent = emailBlastOutput({ ...blast, sender_account: 'abc', batch_size: 25, created_by: 'ada', sent_at: '2026-12-08T11:00:00Z' })
  assertEquals([sent.sender_account_id, sent.batch_size, sent.created_by, sent.sent_at], ['abc', 25, 'ada', '2026-12-08T11:00:00Z'])
})

Deno.test('emailBlastLeadOutput omits empty error and sent_at', () => {
  const row = { id: 'r1', name: 'Ada', email: 'ada@example.com', sent: false, failed: false, error_message: '', sent_at: '', lead: null }
  assertEquals(emailBlastLeadOutput(row), { id: 'r1', name: 'Ada', email: 'ada@example.com', sent: false, failed: false })
  assertEquals(emailBlastLeadOutput({ ...row, failed: true, error_message: 'boom' }).error_message, 'boom')
})

Deno.test('recipientVariables fills lead details without overriding the recipient', () => {
  assertEquals(recipientVariables({ name: 'Ada', email: 'ada@example.com' }, null), {
    name: 'Ada',
    email: 'ada@example.com',
    company: '',
    phone: '',
    title: '',
    industry: '',
    city: '',
    state: '',
    country: '',
    linkedin_url: '',
    website: '',
    category: '',
  })
  const vars = recipientVariables({ name: '', email: 'ada@example.com' }, { name: 'Ada Lovelace', email: 'x@example.com', company: 'Acme', city: '' })
  assertEquals([vars.name, vars.email, vars.company, vars.city], ['Ada Lovelace', 'ada@example.com', 'Acme', ''])
})

Deno.test('batchEnd splits recipients into fixed batches', () => {
  assertEquals(batchEnd(0, 100, 250), 100)
  assertEquals(batchEnd(37, 100, 250), 100)
  assertEquals(batchEnd(100, 100, 250), 200)
  assertEquals(batchEnd(200, 100, 250), 250)
})
