import { assertEquals } from '@std/assert'
import {
  dealOutput,
  defaultPipelineString,
  isLostStage,
  isWonStage,
  leadMatchNeedles,
  nextTask,
  optionalPipelineValue,
  outputFields,
  pipelineDate,
  pipelineString,
  proposalSummary,
  savedAttachments,
  stageSlug,
  statusLabel,
} from './deals.ts'

Deno.test('closed stage classification', () => {
  for (const stage of ['lost', 'closed_lost']) assertEquals(isLostStage(stage), true, stage)
  for (const stage of ['won', 'closed_won']) assertEquals(isWonStage(stage), true, stage)
  for (const stage of ['lead', 'proposal_sent']) {
    assertEquals(isLostStage(stage) || isWonStage(stage), false, stage)
  }
})

Deno.test('optional values and defaults', () => {
  assertEquals(defaultPipelineString(' ', 'INR'), 'INR')
  assertEquals(defaultPipelineString('USD', 'INR'), 'USD')
  assertEquals(optionalPipelineValue(null, 10), 10)
  assertEquals(optionalPipelineValue(undefined, 10), 10)
  assertEquals(optionalPipelineValue(0, 10), 0)
  assertEquals(optionalPipelineValue('', 10), 10)
})

Deno.test('pipelineDate clears empty values and keeps ISO values', () => {
  assertEquals(pipelineDate(''), null)
  assertEquals(pipelineDate('  '), null)
  assertEquals(pipelineDate(null), null)
  assertEquals(pipelineDate('2026-10-21T12:00:00Z'), '2026-10-21T12:00:00Z')
  assertEquals(pipelineDate(1500), '1500')
  assertEquals(pipelineString(' Deal '), 'Deal')
})

Deno.test('status label and stage slug', () => {
  assertEquals(statusLabel('pending_approval'), 'Pending Approval')
  assertEquals(statusLabel(''), '')
  assertEquals(stageSlug(' Demo Scheduled '), 'demo_scheduled')
})

Deno.test('output fields turn empty text into null and dates into record dates', () => {
  const output = outputFields(
    { id: 'a1', name: 'Lead', color: '', sort_order: 0, is_system: false, created: new Date('2026-10-20T12:02:41Z') },
    ['name', 'color', 'sort_order', 'is_system', 'created'],
  )
  assertEquals(output, {
    id: 'a1',
    record_id: 'a1',
    name: 'Lead',
    color: null,
    sort_order: 0,
    is_system: false,
    created: '2026-10-20 12:02:41.000Z',
  })
})

Deno.test('next task prefers open dated tasks, then any dated task', () => {
  const tasks = [
    { title: 'Done', due_date: '2026-10-01', is_done: true },
    { title: 'Open', due_date: '2026-10-05', is_done: false },
    { title: 'Undated', due_date: '', is_done: false },
  ]
  assertEquals(nextTask(tasks)?.title, 'Open')
  assertEquals(nextTask([tasks[0], tasks[2]])?.title, 'Done')
  assertEquals(nextTask([tasks[2]]), null)
})

Deno.test('deal output defaults currency and links the lead', () => {
  const output = dealOutput(
    { id: 'd1', title: 'Deal', currency: '', owner: '', created_by: 'sam', lead: 'l1', amount: 0, health: '' },
    { title: 'Call', due_date: '2026-10-05', is_done: false },
    null,
  )
  assertEquals(output.currency, 'INR')
  assertEquals(output.owner, '')
  assertEquals(output.created_by, 'sam')
  assertEquals(output.lead_id, 'l1')
  assertEquals(output.amount, 0)
  assertEquals(output.health, null)
  assertEquals(output.next_task_title, 'Call')
  assertEquals(output.next_task_due, '2026-10-05')
  assertEquals(output.proposal, null)
})

Deno.test('proposal summary reads totals and saved attachments', () => {
  const summary = proposalSummary(
    {
      id: 'p1',
      proposal_number: 'P-1',
      proposal_type: 'system_created',
      status: 'pending_approval',
      sent_at: '',
      current_version: 2,
      pdf_data_json: JSON.stringify({
        commercial_and_timeline: { one_time_pricing: { total_payable: 1200 }, monthly_pricing: {} },
      }),
    },
    2,
    '["sow.pdf"]',
  )
  assertEquals(summary.status_label, 'Pending Approval')
  assertEquals(summary.version_count, 2)
  assertEquals(summary.saved_attachments, ['sow.pdf'])
  assertEquals(summary.one_time_total, 1200)
  assertEquals(summary.subscription_total, null)
  assertEquals('one_time_total' in proposalSummary({ id: 'p2', pdf_data_json: '{}' }, 0, null), false)
})

Deno.test('saved attachments fall back to the latest version', () => {
  assertEquals(savedAttachments('', null), [])
  assertEquals(savedAttachments('', ''), [])
  assertEquals(savedAttachments('', 'null'), null)
  assertEquals(savedAttachments('a.pdf, b.pdf', '["c.pdf"]'), ['a.pdf', 'b.pdf'])
  assertEquals(savedAttachments('[]', '["c.pdf"]'), ['c.pdf'])
})

Deno.test('lead match needles skip short and placeholder values', () => {
  assertEquals(leadMatchNeedles({ email: ' Jane@Acme.test ', name: '  Jane   Doe ', company: 'Company Name' }), [
    { kind: 'email', value: 'jane@acme.test' },
    { kind: 'name', value: 'jane doe' },
  ])
  assertEquals(leadMatchNeedles({ email: 'ab', company: 'Acme' }), [{ kind: 'company', value: 'acme' }])
  assertEquals(leadMatchNeedles({}), [])
})
