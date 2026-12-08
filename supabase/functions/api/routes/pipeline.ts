import { type Context, Hono } from 'hono'
import { type AppEnv, assertAdmin, type AuthUser, currentUser, requireAuth, requireModule } from '../../_shared/auth.ts'
import { type Db, findById, type Row, sql } from '../../_shared/db.ts'
import { ApiError, badRequest, internal, notFound, readForm, readJSON } from '../../_shared/http.ts'
import { bindBoolPtr, bindIntPtr, bindString, bindStringPtr } from '../../_shared/pipeline/bind.ts'
import {
  ACTIVITY_FIELDS,
  CREATE_INPUT_FIELDS,
  dealOutput,
  defaultPipelineString,
  isDateInputField,
  isLostStage,
  isWonStage,
  leadMatchNeedles,
  nextTask,
  NUMBER_DEAL_FIELDS,
  optionalPipelineValue,
  outputFields,
  pipelineDate,
  pipelineString,
  proposalSummary,
  STAGE_FIELDS,
  stageSlug,
  TASK_FIELDS,
  type TaskRow,
  UPDATE_INPUT_FIELDS,
} from '../../_shared/pipeline/deals.ts'
import { atoi, castFloat, castText, trimSpace } from '../../_shared/pipeline/values.ts'
import { bindOrFail, readBody } from '../../_shared/pipeline/request.ts'

type Ctx = Context<AppEnv>

const FORM_BODY_LIMIT = 32 << 20

export const pipeline = new Hono<AppEnv>({ strict: false })

const pipelineModule = requireModule('pipeline')

function actor(user: AuthUser): string {
  return user.username || user.id
}

async function findRecord(table: string, id: string, what: string): Promise<Row | null> {
  try {
    return await findById(sql, table, trimSpace(id))
  } catch (err) {
    throw internal(`Failed to find ${what.toLowerCase()}.`, err)
  }
}

async function requireRecord(table: string, id: string, what: string): Promise<Row> {
  const row = await findRecord(table, id, what)
  if (!row) throw notFound(`${what} not found.`)
  return row
}

const requireDeal = (c: Ctx) => requireRecord('deals', c.req.param('id') ?? '', 'Deal')

async function findStageBySlug(slug: string): Promise<Row | null> {
  const [stage] = await sql`select * from public.deal_stages where slug = ${slug} order by sort_order, id limit 1`
  return stage ?? null
}

async function logActivity(db: Db, dealId: unknown, type: string, by: string, description: string, oldValue = '', newValue = ''): Promise<Row> {
  const [activity] = await db`
    insert into public.deal_activities (deal, "type", actor, description, old_value, new_value, created)
    values (${String(dealId)}, ${type}, ${by}, ${description}, ${oldValue}, ${newValue}, clock_timestamp())
    returning *
  `
  return activity
}

function groupBy<T extends Row>(rows: T[], key: string): Map<string, T[]> {
  const groups = new Map<string, T[]>()
  for (const row of rows) {
    const id = String(row[key])
    const list = groups.get(id) ?? []
    list.push(row)
    groups.set(id, list)
  }
  return groups
}

async function dealTasks(ids: string[]): Promise<Map<string, TaskRow[]>> {
  try {
    const rows = await sql<(TaskRow & Row)[]>`
      select deal, title, due_date, is_done from public.deal_tasks
      where deal in ${sql(ids)}
      order by (due_date = ''), due_date collate "C", created, id
    `
    return groupBy(rows, 'deal')
  } catch (err) {
    console.error('load deal tasks', err)
    return new Map()
  }
}

async function dealProposals(ids: string[]): Promise<Map<string, Record<string, unknown>>> {
  const summaries = new Map<string, Record<string, unknown>>()
  try {
    const proposals = await sql`
      select distinct on (deal) * from public.proposals
      where deal in ${sql(ids)}
      order by deal, sent_at collate "C" desc, updated desc, created desc, id
    `
    if (proposals.length === 0) return summaries
    const proposalIds = proposals.map((proposal) => String(proposal.id))
    const counts = await sql<{ proposal: string; count: number }[]>`
      select proposal, count(*)::int as count from public.proposal_versions
      where proposal in ${sql(proposalIds)} group by proposal
    `
    const latest = await sql<{ proposal: string; attachment_names: string }[]>`
      select distinct on (proposal) proposal, attachment_names from public.proposal_versions
      where proposal in ${sql(proposalIds)}
      order by proposal, version_number desc, created desc, id
    `
    const countOf = new Map(counts.map((row) => [row.proposal, row.count]))
    const namesOf = new Map(latest.map((row) => [row.proposal, row.attachment_names]))
    for (const proposal of proposals) {
      const id = String(proposal.id)
      summaries.set(String(proposal.deal), proposalSummary(proposal, countOf.get(id) ?? 0, namesOf.get(id) ?? null))
    }
  } catch (err) {
    console.error('load deal proposals', err)
  }
  return summaries
}

async function dealOutputs(deals: Row[]): Promise<Record<string, unknown>[]> {
  if (deals.length === 0) return []
  const ids = deals.map((deal) => String(deal.id))
  const [tasks, proposals] = await Promise.all([dealTasks(ids), dealProposals(ids)])
  return deals.map((deal) => dealOutput(deal, nextTask(tasks.get(String(deal.id)) ?? []), proposals.get(String(deal.id)) ?? null))
}

async function oneDealOutput(deal: Row): Promise<Record<string, unknown>> {
  const [output] = await dealOutputs([deal])
  return output
}

function stageOutput(stage: Row) {
  return outputFields(stage, STAGE_FIELDS)
}

function activityOutput(activity: Row, dealId: unknown) {
  return { ...outputFields(activity, ACTIVITY_FIELDS), deal_id: dealId }
}

function taskOutput(task: Row, dealId: unknown) {
  return { ...outputFields(task, TASK_FIELDS), deal_id: dealId }
}

function dealValue(field: string, value: unknown): unknown {
  return NUMBER_DEAL_FIELDS.has(field) ? castFloat(value) : castText(value)
}

function hasNonFiniteNumber(values: Row): boolean {
  return Object.values(values).some((value) => typeof value === 'number' && !Number.isFinite(value))
}

async function listStages(c: Ctx) {
  try {
    const stages = await sql`select * from public.deal_stages order by sort_order, "name"`
    return c.json(stages.map(stageOutput))
  } catch (err) {
    throw internal('Failed to load deal stages.', err)
  }
}

async function createStage(c: Ctx) {
  assertAdmin(c.get('user'))
  const body = await readBody(c, 'Invalid deal stage.')
  const input = bindOrFail(() => ({
    name: bindString(body, 'name'),
    slug: bindString(body, 'slug'),
    win_probability: bindIntPtr(body, 'win_probability'),
    color: bindString(body, 'color'),
  }), 'Invalid deal stage.')
  if (trimSpace(input.name) === '') throw badRequest('Stage name is required.')
  const slug = input.slug === '' ? stageSlug(input.name) : input.slug
  let existing: Row | null
  try {
    existing = await findStageBySlug(slug)
  } catch (err) {
    throw internal('Could not validate deal stage slug.', err)
  }
  if (existing) throw badRequest('Stage slug already exists.')
  try {
    const [{ count }] = await sql<{ count: number }[]>`select count(*)::int as count from public.deal_stages`
    const [stage] = await sql`
      insert into public.deal_stages ${sql({
        name: trimSpace(input.name),
        slug,
        sort_order: count,
        is_system: false,
        win_probability: input.win_probability ?? 10,
        color: input.color,
      })}
      returning *
    `
    return c.json(stageOutput(stage))
  } catch (err) {
    throw internal('Could not create deal stage.', err)
  }
}

async function updateStage(c: Ctx) {
  assertAdmin(c.get('user'))
  const stage = await requireRecord('deal_stages', c.req.param('id') ?? '', 'Stage')
  const body = await readBody(c, 'Invalid deal stage.')
  const input = bindOrFail(() => ({
    name: bindStringPtr(body, 'name'),
    win_probability: bindIntPtr(body, 'win_probability'),
    color: bindStringPtr(body, 'color'),
  }), 'Invalid deal stage.')
  const changes: Row = {}
  if (input.name !== undefined) changes.name = trimSpace(input.name)
  if (input.win_probability !== undefined) changes.win_probability = input.win_probability
  if (input.color !== undefined) changes.color = input.color
  try {
    const [saved] = Object.keys(changes).length > 0
      ? await sql`update public.deal_stages set ${sql(changes)} where id = ${String(stage.id)} returning *`
      : [stage]
    if (!saved) throw new Error('deal stage disappeared')
    return c.json(stageOutput(saved))
  } catch (err) {
    throw internal('Could not update deal stage.', err)
  }
}

async function deleteStage(c: Ctx) {
  assertAdmin(c.get('user'))
  const stage = await requireRecord('deal_stages', c.req.param('id') ?? '', 'Stage')
  if (stage.is_system === true) throw badRequest('Cannot delete system stage.')
  const fallback = await findStageBySlug('lead').catch(() => null)
  if (!fallback) throw badRequest("Fallback 'lead' stage does not exist. Cannot delete stage.")
  await sql.begin(async (tx) => {
    try {
      await tx`update public.deals set stage = ${String(fallback.slug)} where stage = ${String(stage.slug)}`
    } catch (err) {
      throw internal('Could not move deals to fallback stage.', err)
    }
    try {
      await tx`delete from public.deal_stages where id = ${String(stage.id)}`
    } catch (err) {
      throw internal('Could not delete deal stage.', err)
    }
  })
  return c.body(null, 204)
}

async function listDeals(c: Ctx) {
  let page = 1
  let limit = 50
  const rawPage = c.req.query('page') ?? ''
  if (rawPage !== '') page = atoi(rawPage)
  const rawLimit = c.req.query('limit') ?? ''
  if (rawLimit !== '') limit = atoi(rawLimit)
  const rawPerPage = c.req.query('per_page') ?? ''
  if (rawPerPage !== '') limit = atoi(rawPerPage)
  page = Math.min(Math.max(page, 1), 1_000_000_000)
  if (limit < 1) limit = 50
  if (limit > 500) limit = 500

  let where = sql`true`
  const search = trimSpace(c.req.query('search') ?? '')
  if (search !== '') {
    const pattern = `%${search.toLowerCase()}%`
    where = sql`${where} and (lower(title) like ${pattern} or lower(company) like ${pattern} or lower(contact_name) like ${pattern})`
  }
  const owner = trimSpace(c.req.query('owner') ?? '')
  if (owner !== '') where = sql`${where} and owner = ${owner}`
  const stage = trimSpace(c.req.query('stage') ?? '')
  if (stage !== '') where = sql`${where} and stage = ${stage}`

  let total: number
  try {
    const [row] = await sql<{ total: number }[]>`select count(*)::int as total from public.deals where ${where}`
    total = row.total
  } catch (err) {
    throw internal('Failed to count pipeline deals.', err)
  }
  let deals: Row[]
  try {
    deals = await sql`
      select * from public.deals where ${where}
      order by updated desc, created desc, id
      limit ${limit} offset ${(page - 1) * limit}
    `
  } catch (err) {
    throw internal('Failed to load pipeline deals.', err)
  }
  const items = await dealOutputs(deals)
  const byStage: Record<string, { count: number; total_value: number }> = {}
  try {
    const buckets = await sql<{ stage: string; count: number; total_value: number }[]>`
      select stage, count(*)::int as count, coalesce(sum(amount), 0)::float8 as total_value
      from public.deals where ${where} group by stage
    `
    for (const bucket of buckets) byStage[bucket.stage] = { count: bucket.count, total_value: bucket.total_value }
  } catch (err) {
    throw internal('Failed to calculate pipeline totals.', err)
  }
  return c.json({ items, total, by_stage: byStage })
}

async function getDeal(c: Ctx) {
  return c.json(await oneDealOutput(await requireDeal(c)))
}

async function createDeal(c: Ctx) {
  const user = currentUser(c)
  const input = await readBody(c, 'Invalid deal.')
  const title = pipelineString(input.title)
  if (title === '') throw badRequest('Deal title is required.')
  const slug = pipelineString(input.stage) || 'lead'
  const stage = await findStageBySlug(slug).catch(() => null)
  if (!stage) throw badRequest('Invalid stage.')

  const by = actor(user)
  const deal: Row = {
    title,
    stage: slug,
    currency: defaultPipelineString(input.currency, 'INR'),
    health: defaultPipelineString(input.health, 'green'),
    priority: defaultPipelineString(input.priority, 'medium'),
    owner: defaultPipelineString(input.owner, by),
    created_by: by,
    win_probability: castFloat(optionalPipelineValue(input.win_probability, stage.win_probability)),
  }
  for (const field of CREATE_INPUT_FIELDS) {
    if (Object.hasOwn(input, field)) deal[field] = dealValue(field, pipelineDate(input[field]))
  }
  const leadValue = pipelineString(input.lead_id)
  if (leadValue !== '') {
    const lead = await findRecord('leads', leadValue, 'Lead').catch(() => null)
    if (!lead) throw badRequest('Lead not found.')
    deal.lead = lead.id
  }
  if (hasNonFiniteNumber(deal)) throw internal('Could not create deal.')

  let saved: Row
  try {
    saved = await sql.begin(async (tx) => {
      const [row] = await tx`insert into public.deals ${tx(deal)} returning *`
      await logActivity(tx, row.id, 'created', by, `Created deal '${title}'`)
      const note = pipelineString(input.notes)
      if (note !== '') await logActivity(tx, row.id, 'note_added', by, note)
      return row
    })
  } catch (err) {
    throw internal('Could not create deal.', err)
  }
  return c.json(await oneDealOutput(saved))
}

async function updateDeal(c: Ctx) {
  const deal = await requireDeal(c)
  const input = await readBody(c, 'Invalid deal update.')
  const changes: Row = {}
  let linkedLead: string | null = null
  for (const [key, value] of Object.entries(input)) {
    if (key === 'lead_id') {
      if (value === null || pipelineString(value) === '') {
        changes.lead = null
        linkedLead = null
        continue
      }
      const lead = await findRecord('leads', pipelineString(value), 'Lead').catch(() => null)
      if (!lead) throw badRequest('Lead not found.')
      changes.lead = lead.id
      linkedLead = String(lead.id)
      continue
    }
    if (!UPDATE_INPUT_FIELDS.has(key)) continue
    changes[key] = dealValue(key, isDateInputField(key) ? pipelineDate(value) : value)
  }
  if (hasNonFiniteNumber(changes)) throw badRequest('Could not update deal.')

  const id = String(deal.id)
  const saved = await sql.begin(async (tx) => {
    if (linkedLead !== null) {
      try {
        await tx`update public.proposals set lead = ${linkedLead} where deal = ${id} and lead is null`
      } catch (err) {
        throw internal('Could not update linked proposals.', err)
      }
    }
    try {
      const [row] = Object.keys(changes).length > 0
        ? await tx`update public.deals set ${tx(changes)} where id = ${id} returning *`
        : await tx`update public.deals set updated = now() where id = ${id} returning *`
      if (!row) throw new Error('deal disappeared')
      return row
    } catch (err) {
      throw new ApiError(400, 'Could not update deal.', {}, err)
    }
  })
  return c.json(await oneDealOutput(saved))
}

async function deleteDeal(c: Ctx) {
  const id = String((await requireDeal(c)).id)
  await sql.begin(async (tx) => {
    try {
      await tx`delete from public.deal_tasks where deal = ${id}`
    } catch (err) {
      throw internal('Could not delete deal tasks.', err)
    }
    try {
      await tx`delete from public.deal_activities where deal = ${id}`
    } catch (err) {
      throw internal('Could not delete deal activities.', err)
    }
    try {
      await tx`delete from public.deals where id = ${id}`
    } catch (err) {
      throw internal('Could not delete deal.', err)
    }
  })
  return c.body(null, 204)
}

async function saveDealWithActivity(deal: Row, changes: Row, activity: [string, string, string, string, string], failure: string) {
  try {
    return await sql.begin(async (tx) => {
      const [row] = await tx`update public.deals set ${tx(changes)} where id = ${String(deal.id)} returning *`
      if (!row) throw new Error('deal disappeared')
      await logActivity(tx, row.id, ...activity)
      return row
    })
  } catch (err) {
    throw internal(failure, err)
  }
}

async function moveDeal(c: Ctx) {
  const user = currentUser(c)
  const deal = await requireDeal(c)
  const message = 'A destination stage is required.'
  const body = await readBody(c, message)
  const slug = bindOrFail(() => bindString(body, 'stage'), message)
  if (slug === '') throw badRequest(message)
  const stage = await findStageBySlug(slug).catch(() => null)
  if (!stage) throw badRequest('Invalid stage.')

  const now = new Date().toISOString()
  const changes: Row = { stage: slug, win_probability: stage.win_probability }
  if (isLostStage(slug)) {
    Object.assign(changes, { health: 'red', closed_at: now })
  } else if (isWonStage(slug)) {
    Object.assign(changes, { health: 'green', closed_at: now, loss_reason: '', loss_notes: '' })
  } else {
    Object.assign(changes, { closed_at: '', loss_reason: '', loss_notes: '' })
  }
  const saved = await saveDealWithActivity(
    deal,
    changes,
    ['stage_moved', actor(user), `Moved to ${stage.name}`, String(deal.stage ?? ''), slug],
    'Could not move deal.',
  )
  return c.json(await oneDealOutput(saved))
}

async function closeDeal(c: Ctx) {
  const user = currentUser(c)
  const deal = await requireDeal(c)
  const message = 'Status must be won or lost.'
  const body = await readBody(c, message)
  const input = bindOrFail(() => ({
    status: bindString(body, 'status'),
    loss_reason: bindString(body, 'loss_reason'),
    loss_notes: bindString(body, 'loss_notes'),
  }), message)
  if (input.status !== 'won' && input.status !== 'lost') throw badRequest(message)

  const lost = input.status === 'lost'
  const changes: Row = {
    stage: input.status,
    closed_at: new Date().toISOString(),
    loss_reason: lost ? input.loss_reason : '',
    loss_notes: lost ? input.loss_notes : '',
    win_probability: lost ? 0 : 100,
    health: lost ? 'red' : 'green',
  }
  const saved = await saveDealWithActivity(
    deal,
    changes,
    [lost ? 'closed_lost' : 'closed_won', actor(user), `Marked as ${input.status.toUpperCase()}`, String(deal.stage ?? ''), input.status],
    'Could not close deal.',
  )
  return c.json(await oneDealOutput(saved))
}

async function listActivities(c: Ctx) {
  const deal = await requireDeal(c)
  try {
    const activities = await sql`select * from public.deal_activities where deal = ${String(deal.id)} order by created desc`
    return c.json(activities.map((activity) => activityOutput(activity, deal.id)))
  } catch (err) {
    throw internal('Failed to load deal activities.', err)
  }
}

function noteFrom(value: unknown): string {
  return typeof value === 'string' ? trimSpace(value) : ''
}

async function readNote(c: Ctx): Promise<string> {
  const contentType = (c.req.header('content-type') ?? '').toLowerCase()
  if (contentType.startsWith('multipart/form-data') || contentType.startsWith('application/x-www-form-urlencoded')) {
    try {
      const form = await readForm(c, FORM_BODY_LIMIT)
      if (form.has('note')) return noteFrom(form.get('note'))
    } catch (err) {
      if (!(err instanceof ApiError) || err.status !== 400) throw err
    }
    return noteFrom(c.req.query('note'))
  }
  const fromQuery = noteFrom(c.req.query('note'))
  if (fromQuery !== '') return fromQuery
  try {
    const body = await readJSON<unknown>(c)
    if (body !== null && typeof body === 'object' && !Array.isArray(body)) {
      const record = body as Row
      const key = 'note' in record ? 'note' : Object.keys(record).find((k) => k.toLowerCase() === 'note')
      return key ? noteFrom(record[key]) : ''
    }
  } catch (err) {
    if (!(err instanceof ApiError) || err.status !== 400) throw err
  }
  return ''
}

async function addNote(c: Ctx) {
  const user = currentUser(c)
  const deal = await requireDeal(c)
  const note = await readNote(c)
  if (note === '') throw badRequest('Note cannot be empty.')
  try {
    const activity = await logActivity(sql, deal.id, 'note_added', actor(user), note)
    return c.json(activityOutput(activity, deal.id))
  } catch (err) {
    throw internal('Could not add note.', err)
  }
}

async function requireTask(c: Ctx, deal: Row): Promise<Row> {
  const task = await findRecord('deal_tasks', c.req.param('taskId') ?? '', 'Task')
  if (!task || task.deal !== deal.id) throw notFound('Task not found.')
  return task
}

function bindTask(body: Row, message: string) {
  return bindOrFail(() => ({
    title: bindString(body, 'title'),
    due_date: bindStringPtr(body, 'due_date'),
    is_done: bindBoolPtr(body, 'is_done'),
    assigned_to: bindStringPtr(body, 'assigned_to'),
  }), message)
}

async function listTasks(c: Ctx) {
  const deal = await requireDeal(c)
  try {
    const tasks = await sql`
      select * from public.deal_tasks where deal = ${String(deal.id)}
      order by (due_date = ''), due_date collate "C", created, id
    `
    return c.json(tasks.map((task) => taskOutput(task, deal.id)))
  } catch (err) {
    throw internal('Failed to load deal tasks.', err)
  }
}

async function createTask(c: Ctx) {
  const user = currentUser(c)
  const deal = await requireDeal(c)
  const message = 'Task title is required.'
  const input = bindTask(await readBody(c, message), message)
  const title = trimSpace(input.title)
  if (title === '') throw badRequest(message)
  const by = actor(user)
  try {
    const task = await sql.begin(async (tx) => {
      const [row] = await tx`
        insert into public.deal_tasks ${tx({
          deal: String(deal.id),
          title,
          due_date: input.due_date === undefined ? '' : pipelineDate(input.due_date) ?? '',
          is_done: false,
          assigned_to: input.assigned_to ?? '',
          created_by: by,
        })}
        returning *
      `
      await logActivity(tx, deal.id, 'task_added', by, `Added task: ${title}`)
      return row
    })
    return c.json(taskOutput(task, deal.id))
  } catch (err) {
    throw internal('Could not create deal task.', err)
  }
}

async function updateTask(c: Ctx) {
  const user = currentUser(c)
  const deal = await requireDeal(c)
  const task = await requireTask(c, deal)
  const input = bindTask(await readBody(c, 'Invalid task update.'), 'Invalid task update.')
  const changes: Row = {}
  if (input.title !== '') changes.title = trimSpace(input.title)
  if (input.due_date !== undefined) changes.due_date = pipelineDate(input.due_date) ?? ''
  if (input.is_done !== undefined) changes.is_done = input.is_done
  if (input.assigned_to !== undefined) changes.assigned_to = input.assigned_to
  try {
    const saved = await sql.begin(async (tx) => {
      const [row] = Object.keys(changes).length > 0
        ? await tx`update public.deal_tasks set ${tx(changes)} where id = ${String(task.id)} returning *`
        : [task]
      if (!row) throw new Error('deal task disappeared')
      if (task.is_done !== true && row.is_done === true) {
        await logActivity(tx, deal.id, 'task_done', actor(user), `Completed task: ${row.title}`)
      }
      return row
    })
    return c.json(taskOutput(saved, deal.id))
  } catch (err) {
    throw internal('Could not update deal task.', err)
  }
}

async function deleteTask(c: Ctx) {
  const deal = await requireDeal(c)
  const task = await requireTask(c, deal)
  try {
    await sql`delete from public.deal_tasks where id = ${String(task.id)}`
  } catch (err) {
    throw internal('Could not delete deal task.', err)
  }
  return c.body(null, 204)
}

interface LeadMatch {
  id: string
  name: string
  email: string
  company: string
  match: string
}

async function findLeadMatches(c: Ctx) {
  const needles = leadMatchNeedles({ email: c.req.query('email'), name: c.req.query('name'), company: c.req.query('company') })
  const found = new Map<string, LeadMatch>()
  try {
    for (const needle of needles) {
      const leads = await sql<{ id: string; name: string; email: string; company: string }[]>`
        select id, "name", email, company from public.leads
        where lower(private.pipeline_trim(${sql(needle.kind)})) = ${needle.value}
        order by created, id
        limit 5
      `
      for (const lead of leads) found.set(lead.id, { ...lead, match: needle.kind })
    }
  } catch (err) {
    throw internal('Could not find matching leads.', err)
  }
  const result = [...found.values()].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)).slice(0, 5)
  return c.json(result)
}

pipeline.get('/api/pipeline', requireAuth, pipelineModule, listDeals)
pipeline.post('/api/pipeline', requireAuth, pipelineModule, createDeal)
pipeline.get('/api/pipeline/stages', requireAuth, pipelineModule, listStages)
pipeline.post('/api/pipeline/stages', requireAuth, pipelineModule, createStage)
pipeline.patch('/api/pipeline-stages/:id', requireAuth, pipelineModule, updateStage)
pipeline.delete('/api/pipeline/stages/:id', requireAuth, pipelineModule, deleteStage)
pipeline.get('/api/pipeline/lead-matches', requireAuth, pipelineModule, findLeadMatches)
pipeline.get('/api/pipeline/:id', requireAuth, pipelineModule, getDeal)
pipeline.patch('/api/pipeline/:id', requireAuth, pipelineModule, updateDeal)
pipeline.delete('/api/pipeline/:id', requireAuth, pipelineModule, deleteDeal)
pipeline.patch('/api/pipeline/:id/stage', requireAuth, pipelineModule, moveDeal)
pipeline.patch('/api/pipeline/:id/close', requireAuth, pipelineModule, closeDeal)
pipeline.get('/api/pipeline/:id/activities', requireAuth, pipelineModule, listActivities)
pipeline.post('/api/pipeline/:id/notes', requireAuth, pipelineModule, addNote)
pipeline.get('/api/pipeline/:id/tasks', requireAuth, pipelineModule, listTasks)
pipeline.post('/api/pipeline/:id/tasks', requireAuth, pipelineModule, createTask)
pipeline.patch('/api/pipeline/:id/tasks/:taskId', requireAuth, pipelineModule, updateTask)
pipeline.delete('/api/pipeline/:id/tasks/:taskId', requireAuth, pipelineModule, deleteTask)
