import { Hono } from 'hono'
import { type AppEnv, assertModule, currentUser, requireAuth } from '../../_shared/auth.ts'
import { type Db, isUUID, sql } from '../../_shared/db.ts'
import { pbDate } from '../../_shared/format.ts'
import { badRequest, internal, notFound } from '../../_shared/http.ts'
import { type Body, bindJSON, fields } from '../../_shared/email/bind.ts'
import { fileExtension, validateEmailCSV } from '../../_shared/email/csv.ts'
import {
  addLeadIDsToList,
  chunks,
  leadFilterWhere,
  likePattern,
  listableLead,
  listMemberCount,
  skipLeadOutreachSync,
} from '../../_shared/email/list-db.ts'
import {
  cleanEmailListInput,
  extractPastedEmails,
  LEAD_PAGE_SIZE,
  leadFilterFrom,
  LIST_MEMBER_PAGE_SIZE,
  MAX_LEADS_PER_ADDITION,
  MAX_PASTED_ADDRESSES,
  parsePositiveInt,
  uniqueLowercase,
} from '../../_shared/email/lists.ts'
import { readEmailCSVUpload } from '../../_shared/email/upload.ts'

interface ListRow {
  id: string
  name: string
  description: string
  created_by: string
  created: Date
}

const LIST_COLUMNS = sql`l.id, l."name", l.description, l.created_by, l.created`

async function findList(db: Db, id: string): Promise<ListRow | null> {
  if (!isUUID(id)) return null
  const [row] = await db<ListRow[]>`select ${LIST_COLUMNS} from public.lead_lists l where l.id = ${id}`
  return row ?? null
}

async function listFromPath(id: string, user: Parameters<typeof assertModule>[0]): Promise<ListRow> {
  assertModule(user, 'email_blasts')
  let list: ListRow | null
  try {
    list = await findList(sql, id)
  } catch (err) {
    throw internal('Could not load the list.', err)
  }
  if (!list) throw notFound('List not found.')
  return list
}

async function listOutput(list: ListRow, memberCount?: number) {
  return {
    id: list.id,
    name: list.name,
    description: list.description,
    created_by: list.created_by,
    created: pbDate(list.created),
    member_count: memberCount ?? await listMemberCount(sql, list.id),
  }
}

async function listNameTaken(name: string, exceptId: string | null): Promise<boolean> {
  try {
    const rows = await sql`select 1 from public.lead_lists where "name" = ${name} and id is distinct from ${exceptId}::uuid limit 1`
    return rows.length > 0
  } catch (err) {
    throw internal('Could not check list names.', err)
  }
}

function listInput(body: Body) {
  const input = fields(body, 'Invalid list.')
  const cleaned = cleanEmailListInput(input.string('name'), input.string('description'))
  if (cleaned.problem) throw badRequest(cleaned.problem)
  return cleaned
}

export const emailLists = new Hono<AppEnv>({ strict: false })

emailLists.get('/api/email-lists', requireAuth, async (c) => {
  assertModule(currentUser(c), 'email_blasts')
  try {
    const rows = await sql<(ListRow & { member_count: number })[]>`
      select ${LIST_COLUMNS},
        (select count(*)::int from public.lead_list_members m where m."list" = l.id) as member_count
      from public.lead_lists l
      order by l.created desc
    `
    return c.json(await Promise.all(rows.map((row) => listOutput(row, row.member_count))))
  } catch (err) {
    throw internal('Could not load lists.', err)
  }
})

emailLists.post('/api/email-lists', requireAuth, async (c) => {
  const user = assertModule(currentUser(c), 'email_blasts')
  const input = listInput(await bindJSON(c, 'Invalid list.', 1 << 16))
  if (await listNameTaken(input.name, null)) throw badRequest('A list with this name already exists.')
  let list: ListRow
  try {
    ;[list] = await sql<ListRow[]>`
      insert into public.lead_lists as l ("name", description, created_by)
      values (${input.name}, ${input.description}, ${user.username})
      returning ${LIST_COLUMNS}
    `
  } catch (err) {
    throw internal('Could not create the list.', err)
  }
  return c.json(await listOutput(list, 0))
})

emailLists.get('/api/email-lists/leads', requireAuth, async (c) => {
  assertModule(currentUser(c), 'email_blasts')
  const listId = c.req.query('list_id') ?? ''
  const list = isUUID(listId) ? listId : null
  const page = parsePositiveInt(c.req.query('page') ?? '') ?? 1
  const where = leadFilterWhere(leadFilterFrom((key) => c.req.query(key) ?? ''))
  const inList = sql`exists (select 1 from public.lead_list_members m where m."list" = ${list}::uuid and m.lead = l.id)`
  try {
    const [counts] = await sql<{ total: number; addable: number }[]>`
      select count(*)::int as total,
        coalesce(sum(case when ${listableLead()} and not ${inList} then 1 else 0 end), 0)::int as addable
      from public.leads l where ${where}
    `
    const items = await sql`
      select l.id as lead_id, l."name", l.email, l.company, l.industry, l.country, l.status,
        ${inList} as in_list, (${listableLead()}) as listable
      from public.leads l where ${where}
      order by lower(l."name"), l.id
      limit ${LEAD_PAGE_SIZE} offset ${(page - 1) * LEAD_PAGE_SIZE}
    `
    return c.json({ items, page, per_page: LEAD_PAGE_SIZE, total: counts.total, addable: counts.addable })
  } catch (err) {
    throw internal('Could not load leads.', err)
  }
})

emailLists.get('/api/email-lists/lead-filters', requireAuth, async (c) => {
  assertModule(currentUser(c), 'email_blasts')
  const columns = {
    statuses: 'status',
    industries: 'industry',
    countries: 'country',
    categories: 'category',
    sources: 'source',
    tags: 'tag',
  } as const
  try {
    const selects = Object.entries(columns).map(([key, column]) => sql`
      select ${key}::text as key, v from (
        select v from (
          select distinct trim(${sql(column)}) as v from public.leads where trim(${sql(column)}) <> ''
        ) d
        order by lower(v), v
        limit 500
      ) t
    `)
    const union = selects.reduce((query, next) => sql`${query} union all ${next}`)
    const rows = await sql<{ key: string; v: string }[]>`select key, v from (${union}) u order by key, lower(v), v`
    const filters: Record<string, string[]> = Object.fromEntries(Object.keys(columns).map((key) => [key, []]))
    for (const row of rows) filters[row.key].push(row.v)
    return c.json(filters)
  } catch (err) {
    throw internal('Could not load lead filters.', err)
  }
})

emailLists.patch('/api/email-lists/:id', requireAuth, async (c) => {
  const list = await listFromPath(c.req.param('id'), c.get('user'))
  const input = listInput(await bindJSON(c, 'Invalid list.', 1 << 16))
  if (await listNameTaken(input.name, list.id)) throw badRequest('A list with this name already exists.')
  let updated: ListRow
  try {
    ;[updated] = await sql<ListRow[]>`
      update public.lead_lists l set "name" = ${input.name}, description = ${input.description}
      where l.id = ${list.id}
      returning ${LIST_COLUMNS}
    `
  } catch (err) {
    throw internal('Could not update the list.', err)
  }
  return c.json(await listOutput(updated))
})

emailLists.delete('/api/email-lists/:id', requireAuth, async (c) => {
  const list = await listFromPath(c.req.param('id'), c.get('user'))
  try {
    await sql.begin(async (tx) => {
      await tx`delete from public.lead_list_members where "list" = ${list.id}`
      await tx`delete from public.lead_lists where id = ${list.id}`
    })
  } catch (err) {
    throw internal('Could not delete the list.', err)
  }
  return c.body(null, 204)
})

emailLists.get('/api/email-lists/:id/members', requireAuth, async (c) => {
  const list = await listFromPath(c.req.param('id'), c.get('user'))
  const pattern = likePattern(c.req.query('q') ?? '')
  const page = parsePositiveInt(c.req.query('page') ?? '') ?? 1
  const from = sql`
    from public.lead_list_members m join public.leads l on l.id = m.lead
    where m."list" = ${list.id}
      and (lower(l."name") like ${pattern} escape '' or lower(l.email) like ${pattern} escape ''
        or lower(l.company) like ${pattern} escape '')
  `
  try {
    const [total] = await sql<{ count: number }[]>`select count(*)::int as count ${from}`
    const items = await sql`
      select l.id as lead_id, l."name", l.email, l.company ${from}
      order by lower(l."name"), l.id
      limit ${LIST_MEMBER_PAGE_SIZE} offset ${(page - 1) * LIST_MEMBER_PAGE_SIZE}
    `
    return c.json({ items, page, per_page: LIST_MEMBER_PAGE_SIZE, total: total.count })
  } catch (err) {
    throw internal('Could not load list members.', err)
  }
})

emailLists.post('/api/email-lists/:id/members', requireAuth, async (c) => {
  const list = await listFromPath(c.req.param('id'), c.get('user'))
  const leadIds = fields(await bindJSON(c, 'Invalid request.', 1 << 20), 'Invalid request.').strings('lead_ids')
  if (leadIds.length === 0 || leadIds.length > MAX_LEADS_PER_ADDITION) {
    throw badRequest(`Choose between 1 and ${MAX_LEADS_PER_ADDITION} leads.`)
  }
  try {
    return c.json(await sql.begin((tx) => addLeadIDsToList(tx, list.id, leadIds)))
  } catch (err) {
    throw internal('Could not add leads to the list.', err)
  }
})

emailLists.post('/api/email-lists/:id/members/by-filter', requireAuth, async (c) => {
  const list = await listFromPath(c.req.param('id'), c.get('user'))
  const input = fields(await bindJSON(c, 'Invalid request.', 1 << 16), 'Invalid request.')
  const where = leadFilterWhere(leadFilterFrom((key) => input.string(key)))
  let matched: number
  try {
    ;[{ n: matched }] = await sql<{ n: number }[]>`select count(*)::int as n from public.leads l where ${where}`
  } catch (err) {
    throw internal('Could not count matching leads.', err)
  }
  let added: number
  try {
    added = await sql.begin(async (tx) => {
      const inserted = await tx`
        insert into public.lead_list_members ("list", lead)
        select ${list.id}, l.id from public.leads l where ${where} and ${listableLead()}
        on conflict ("list", lead) do nothing
      `
      return inserted.count
    })
  } catch (err) {
    throw internal('Could not add the matching leads.', err)
  }
  let eligible: number
  try {
    ;[{ n: eligible }] = await sql<{ n: number }[]>`
      select count(*)::int as n from public.leads l where ${where} and ${listableLead()}
    `
  } catch (err) {
    throw internal('Could not count matching leads.', err)
  }
  return c.json({ added, already_in_list: eligible - added, excluded: matched - eligible })
})

emailLists.post('/api/email-lists/:id/members/paste', requireAuth, async (c) => {
  const list = await listFromPath(c.req.param('id'), c.get('user'))
  const input = fields(await bindJSON(c, 'Invalid request.', 2 << 20), 'Invalid request.')
  const text = input.string('text')
  const createMissing = input.bool('create_missing') ?? false
  const found = extractPastedEmails(text, MAX_PASTED_ADDRESSES + 1)
  if (found.length === 0) throw badRequest('No email addresses found in the pasted text.')
  if (found.length > MAX_PASTED_ADDRESSES) throw badRequest('Paste at most 20,000 addresses at a time.')
  const addresses = uniqueLowercase(found)

  try {
    const result = await sql.begin(async (tx) => {
      await skipLeadOutreachSync(tx)
      const leadIds: string[] = []
      const known = new Set<string>()
      for (const chunk of chunks(addresses)) {
        const rows = await tx<{ id: string; email: string }[]>`
          select id, lower(trim(email)) as email from public.leads where lower(trim(email)) in ${tx(chunk)}
        `
        for (const row of rows) {
          leadIds.push(row.id)
          known.add(row.email)
        }
      }
      const missing = addresses.filter((address) => !known.has(address))
      const unknown = createMissing ? [] : missing
      if (createMissing) {
        const leads = missing.map((address) => ({
          name: address.split('@')[0],
          email: address,
          source: 'list_import',
          status: 'new',
        }))
        for (const chunk of chunks(leads)) {
          const created = await tx<{ id: string }[]>`insert into public.leads ${tx(chunk)} returning id`
          leadIds.push(...created.map((row) => row.id))
        }
      }
      const added = await addLeadIDsToList(tx, list.id, leadIds)
      return { added, created: createMissing ? missing.length : 0, unknown }
    })
    return c.json({
      added: result.added.added,
      already_in_list: result.added.already_in_list,
      excluded: result.added.excluded,
      new_leads: result.created,
      not_found: result.unknown.length,
      not_found_sample: result.unknown.slice(0, 20),
    })
  } catch (err) {
    throw internal('Could not add the pasted addresses.', err)
  }
})

emailLists.post('/api/email-lists/:id/members/from-list', requireAuth, async (c) => {
  const list = await listFromPath(c.req.param('id'), c.get('user'))
  const message = 'Choose a list to copy from.'
  const sourceId = fields(await bindJSON(c, message, 1 << 12), message).string('source_list_id')
  if (sourceId === '') throw badRequest('Choose a list to copy from.')
  if (sourceId === list.id) throw badRequest('Choose a different list to copy from.')
  let source: ListRow | null
  try {
    source = await findList(sql, sourceId)
  } catch (err) {
    throw internal('Could not load the list.', err)
  }
  if (!source) throw notFound('The list to copy from was not found.')
  try {
    const result = await sql.begin(async (tx) => {
      const inserted = await tx`
        insert into public.lead_list_members ("list", lead)
        select ${list.id}, l.id from public.lead_list_members m join public.leads l on l.id = m.lead
        where m."list" = ${source.id} and ${listableLead()}
        on conflict ("list", lead) do nothing
      `
      const [eligible] = await tx<{ n: number }[]>`
        select count(*)::int as n from public.lead_list_members m join public.leads l on l.id = m.lead
        where m."list" = ${source.id} and ${listableLead()}
      `
      const [total] = await tx<{ n: number }[]>`select count(*)::int as n from public.lead_list_members where "list" = ${source.id}`
      return { added: inserted.count, already_in_list: eligible.n - inserted.count, excluded: total.n - eligible.n }
    })
    return c.json(result)
  } catch (err) {
    throw internal('Could not copy the list.', err)
  }
})

emailLists.post('/api/email-lists/:id/members/remove', requireAuth, async (c) => {
  const list = await listFromPath(c.req.param('id'), c.get('user'))
  const input = fields(await bindJSON(c, 'Invalid request.', 1 << 20), 'Invalid request.')
  const leadIds = input.strings('lead_ids')
  const all = input.bool('all') ?? false
  if (!all && (leadIds.length === 0 || leadIds.length > MAX_LEADS_PER_ADDITION)) {
    throw badRequest('Choose the leads to remove.')
  }
  try {
    const removed = await sql.begin(async (tx) => {
      if (all) return (await tx`delete from public.lead_list_members where "list" = ${list.id}`).count
      let count = 0
      for (const chunk of chunks(leadIds.filter(isUUID))) {
        count += (await tx`delete from public.lead_list_members where "list" = ${list.id} and lead in ${tx(chunk)}`).count
      }
      return count
    })
    return c.json({ removed })
  } catch (err) {
    throw internal('Could not remove the leads.', err)
  }
})

emailLists.delete('/api/email-lists/:id/members/:lead_id', requireAuth, async (c) => {
  const list = await listFromPath(c.req.param('id'), c.get('user'))
  const leadId = c.req.param('lead_id')
  if (!isUUID(leadId)) throw notFound('That lead is not in the list.')
  let member: { id: string } | undefined
  try {
    ;[member] = await sql<{ id: string }[]>`
      select id from public.lead_list_members where "list" = ${list.id} and lead = ${leadId} limit 1
    `
  } catch (err) {
    throw internal('Could not load the list member.', err)
  }
  if (!member) throw notFound('That lead is not in the list.')
  try {
    await sql`delete from public.lead_list_members where id = ${member.id}`
  } catch (err) {
    throw internal('Could not remove the lead.', err)
  }
  return c.body(null, 204)
})

emailLists.post('/api/email-lists/:id/import-csv', requireAuth, async (c) => {
  const list = await listFromPath(c.req.param('id'), c.get('user'))
  const upload = await readEmailCSVUpload(c)
  if (fileExtension(upload.filename).toLowerCase() !== '.csv') throw badRequest('Only CSV files are accepted.')
  const preview = validateEmailCSV(upload.content, null)
  const rows = preview.rows.filter((row) => row.valid)
  try {
    const result = await sql.begin(async (tx) => {
      await skipLeadOutreachSync(tx)
      const known = new Map<string, string>()
      for (const chunk of chunks(rows.map((row) => row.email))) {
        const leads = await tx<{ id: string; email: string }[]>`select id, email from public.leads where email in ${tx(chunk)}`
        for (const lead of leads) known.set(lead.email, lead.id)
      }
      const missing = rows.filter((row) => !known.has(row.email))
      for (const chunk of chunks(missing)) {
        const created = await tx<{ id: string; email: string }[]>`
          insert into public.leads ${tx(chunk.map((row) => ({
            name: row.name,
            email: row.email,
            company: row.company ?? '',
            source: 'list_import',
            status: 'new',
          })))}
          returning id, email
        `
        for (const lead of created) known.set(lead.email, lead.id)
      }
      const added = await addLeadIDsToList(tx, list.id, rows.map((row) => known.get(row.email) ?? ''))
      return { added, created: missing.length }
    })
    return c.json({
      added: result.added.added,
      new_leads: result.created,
      already_in_list: result.added.already_in_list,
      excluded: result.added.excluded,
      skipped: preview.invalid_count + preview.duplicate_count,
    })
  } catch (err) {
    throw internal('Could not import the CSV into the list.', err)
  }
})

emailLists.post('/api/email/campaigns/:campaign_id/attach-list', requireAuth, async (c) => {
  assertModule(currentUser(c), 'email_blasts')
  const campaignId = c.req.param('campaign_id')
  const [blast] = isUUID(campaignId) ? await sql<{ id: string }[]>`select id from public.email_blasts where id = ${campaignId}` : []
  if (!blast) throw notFound('Email blast not found.')
  const listId = fields(await bindJSON(c, 'Choose a list.', 1 << 12), 'Choose a list.').string('list_id')
  if (listId === '') throw badRequest('Choose a list.')
  let list: ListRow | null
  try {
    list = await findList(sql, listId)
  } catch (err) {
    throw internal('Could not load the list.', err)
  }
  if (!list) throw notFound('List not found.')

  let people: { lead_id: string; name: string; email: string }[]
  try {
    people = await sql<{ lead_id: string; name: string; email: string }[]>`
      select l.id as lead_id, l."name", l.email
      from public.lead_list_members m join public.leads l on l.id = m.lead
      where m."list" = ${list.id} and ${listableLead()}
      order by lower(l."name"), l.id
    `
  } catch (err) {
    throw internal('Could not load the list members.', err)
  }
  if (people.length === 0) {
    throw badRequest('This list has no leads that can be emailed (they need an address and must not be unsubscribed).')
  }
  const seen = new Set<string>()
  const recipients: { campaign: string; lead: string; name: string; email: string; sent: boolean; failed: boolean }[] = []
  for (const person of people) {
    const address = person.email.trim().toLowerCase()
    if (seen.has(address)) continue
    seen.add(address)
    recipients.push({
      campaign: blast.id,
      lead: person.lead_id,
      name: person.name,
      email: person.email.trim(),
      sent: false,
      failed: false,
    })
  }
  try {
    await sql.begin(async (tx) => {
      const [locked] = await tx`select id from public.email_blasts where id = ${blast.id} for update`
      if (!locked) throw new Error('email blast disappeared')
      for (const chunk of chunks(recipients)) await tx`insert into public.email_blast_leads ${tx(chunk)}`
      await tx`update public.email_blasts set total_recipients = ${recipients.length} where id = ${blast.id}`
    })
  } catch (err) {
    throw internal('Could not attach the list recipients.', err)
  }
  const members = await listMemberCount(sql, list.id)
  return c.json({ added: recipients.length, skipped: people.length - recipients.length, excluded: members - people.length })
})
