import { type Context, Hono } from 'hono'
import { assertAdmin, type AppEnv, type AuthUser, hasModule } from '../../_shared/auth.ts'
import { requireCronSecret, runInBackground } from '../../_shared/cron.ts'
import { isUniqueViolation, sql, type Tx } from '../../_shared/db.ts'
import { isValidEmail } from '../../_shared/gmail.ts'
import { ApiError, badRequest, errorResponse, forbidden, internal, notFound, readForm, unauthorized } from '../../_shared/http.ts'
import { BUCKETS, downloadFile, removeFiles } from '../../_shared/storage.ts'
import {
  attachmentKey, attachmentNames, proposalFolder, saveUploads, serveFile,
} from '../../_shared/proposals/attachments.ts'
import { parseMailDate, parseProposalDate, sameProposalDate, validateSchedule } from '../../_shared/proposals/dates.ts'
import {
  decodeBase64URL, gmailAccessToken, gmailGet, type GmailMessage, parseGmailMessage, proposalSender, replyDescription,
  type ThreadMessage,
} from '../../_shared/proposals/gmail.ts'
import {
  emptyProposalInput, isSafeFilename, MAX_MULTIPART_BYTES, parseProposalInput, type ProposalInput, readProposalForm,
} from '../../_shared/proposals/input.ts'
import { contentDisposition } from '../../_shared/proposals/mime.ts'
import { claimProposalNumber, formatProposalNumber, type NumberedProposal, parseProposalNumber } from '../../_shared/proposals/numbers.ts'
import { proposalOutput, proposalOutputs } from '../../_shared/proposals/output.ts'
import {
  type ActivityRow, displayName, displayNames, fieldsOut, findProposal, findRecord, findVersion, isProposalSent,
  LOOKUP_ERROR, logActivity, notify, notifyApprovers, type ProposalRow, resolveAssignee, type StatusRow, type VersionRow,
} from '../../_shared/proposals/records.ts'
import { runReminderCycle } from '../../_shared/proposals/reminders.ts'
import { sendProposalVersion } from '../../_shared/proposals/send.ts'
import {
  escapeLike, fillVariables, folderSlug, LEAD_VARIABLES, revisionEmailBody, statusSlug, stripReplyPrefix,
} from '../../_shared/proposals/text.ts'

export const proposals = new Hono<AppEnv>({ strict: false })

const BASE = '/api/proposal-lifecycle'
const MAX_JSON_BYTES = 16 * 1024 * 1024
const WORKFLOW_STATUSES = ['approved', 'pending_approval', 'draft', 'rejected', 'sent']
const INVOICE_STEPS = ['pending', 'generated', 'sent', 'completed']

type Ctx = Context<AppEnv>

function proposalAccess(c: Ctx): AuthUser {
  const user = c.get('user')
  if (!user) throw unauthorized()
  if (!hasModule(user, 'proposals')) throw forbidden('Proposal module access is required.')
  return user
}

async function readJSONBody(c: Ctx, message: string): Promise<unknown> {
  if (Number(c.req.header('content-length') ?? '0') > MAX_JSON_BYTES) throw new ApiError(413, 'Request entity too large.')
  const text = await c.req.text()
  if (text.length > MAX_JSON_BYTES) throw new ApiError(413, 'Request entity too large.')
  if (text.trim() === '') return null
  try {
    return JSON.parse(text)
  } catch {
    throw badRequest(message)
  }
}

async function bindProposal(c: Ctx): Promise<ProposalInput> {
  if ((c.req.header('content-type') ?? '').startsWith('multipart/form-data')) {
    let form: FormData
    try {
      form = await readForm(c, MAX_MULTIPART_BYTES)
    } catch (err) {
      if (err instanceof ApiError && err.status === 400) throw badRequest('Invalid proposal multipart payload.')
      throw err
    }
    return await readProposalForm(form)
  }
  const raw = await readJSONBody(c, 'Invalid proposal payload.')
  return raw === null ? emptyProposalInput() : parseProposalInput(raw, 'Invalid proposal payload.')
}

function withProposalId(c: Ctx, err: unknown, id: string): Response {
  const response = errorResponse(err, c)
  response.headers.set('X-Proposal-Id', id)
  return response
}

const now = () => new Date().toISOString()

function listConditions(params: URLSearchParams, user: AuthUser, leadId: string) {
  const conditions: ReturnType<typeof sql.unsafe>[] = []
  for (const field of ['status', 'proposal_type']) {
    const value = params.get(field)
    if (value) conditions.push(sql`${sql(field)} = ${value}`)
  }
  if (params.get('assigned_to_me') === 'true') conditions.push(sql`assigned_accounts_user = ${user.username}`)
  if (params.get('open_only') === 'true') conditions.push(sql`status <> 'signed' and proposal_type = 'system_created'`)
  if (leadId) conditions.push(sql`lead = ${leadId}`)
  const search = params.get('search')
  if (search) {
    const pattern = `%${escapeLike(search)}%`
    conditions.push(sql`(lead_name ilike ${pattern} or lead_email ilike ${pattern} or subject ilike ${pattern})`)
  }
  return conditions.length ? conditions.reduce((all, next) => sql`${all} and ${next}`) : sql`true`
}

function pagination(params: URLSearchParams): { page: number; limit: number } {
  const result = { page: 1, limit: 50 }
  for (const key of ['page', 'limit'] as const) {
    if (!params.has(key)) continue
    const raw = params.get(key) ?? ''
    const n = /^[+-]?\d+$/.test(raw) ? Number(raw) : NaN
    if (!Number.isSafeInteger(n) || n < 1 || (key === 'limit' && n > 500)) throw badRequest('Invalid proposal pagination.')
    result[key] = n
  }
  return result
}

proposals.get(BASE, async (c) => {
  const user = proposalAccess(c)
  const params = new URL(c.req.url).searchParams
  const { page, limit } = pagination(params)
  let leadId = ''
  if (params.get('lead_id')) leadId = (await findRecord(sql, 'leads', params.get('lead_id') ?? '')).id as string
  const [{ total }] = await sql<{ total: number }[]>`
    select count(*)::int as total from public.proposals where ${listConditions(params, user, leadId)}
  `
  const pages = Math.max(1, Math.ceil(total / limit))
  const start = page <= pages ? (page - 1) * limit : total
  const rows = await sql<ProposalRow[]>`
    select * from public.proposals where ${listConditions(params, user, leadId)}
    order by created desc, id desc limit ${limit} offset ${start}
  `
  return c.json({ items: await proposalOutputs(sql, rows), total, page, pages })
})

interface LeadRow {
  id: string
  name: string
  email: string
  company: string
}

interface SenderRow {
  id: string
  name: string
  email: string
}

async function allNumbers(db: Tx | typeof sql): Promise<NumberedProposal[]> {
  return await db<NumberedProposal[]>`select id, proposal_number from public.proposals order by created`
}

proposals.post(BASE, async (c) => {
  const user = proposalAccess(c)
  const body = await bindProposal(c)
  validateSchedule(body.deadline ?? '', body.reminder_date ?? '')
  for (const address of [...body.cc_emails, ...body.bcc_emails]) {
    if (!isValidEmail(address)) throw badRequest('CC/BCC must contain valid email addresses.')
  }
  const authority = hasModule(user, 'proposal_approval')
  const actor = user.username
  const p = await sql.begin(async (tx) => {
    const lead = await findRecord<LeadRow>(tx, 'leads', body.lead_id)
    if (lead.email === '') throw badRequest('Selected lead has no email address.')
    const sender = await findRecord<SenderRow>(tx, 'sender_accounts', body.sender_account_id)
    let subject = body.subject
    let html = body.body_html
    let text = body.body_text
    let template: string | null = null
    if (body.template_id) {
      const row = await findRecord<{ id: string; subject: string; body_html: string; body_text: string }>(
        tx, 'email_templates', body.template_id,
      )
      template = row.id
      subject = row.subject
      html = row.body_html
      text = row.body_text
    }
    if (subject.trim() === '' || html.trim() === '') throw badRequest('Provide a template or a subject and email body.')
    await tx`select pg_advisory_xact_lock(hashtext('proposal_number'))`
    const number = claimProposalNumber(body.proposal_number, await allNumbers(tx))
    const deal = body.deal_id ? (await findRecord(tx, 'deals', body.deal_id)).id as string : null
    const variables: Record<string, string> = { sender_name: sender.name, sender_email: sender.email }
    for (const key of LEAD_VARIABLES) variables[key] = String((lead as unknown as Record<string, unknown>)[key] ?? '')
    const record = {
      lead: lead.id, sender_account: sender.id, template, deal,
      lead_name: lead.name, lead_email: lead.email, sender_name: sender.name, sender_email: sender.email,
      subject: fillVariables(subject, variables), body_html: fillVariables(html, variables), body_text: fillVariables(text, variables),
      cc_emails: body.cc_emails.join(','), bcc_emails: body.bcc_emails.join(','),
      deadline: body.deadline ?? '', reminder_date: body.reminder_date ?? '',
      status: authority ? 'approved' : 'pending_approval', proposal_type: 'system_created', current_version: 1,
      invoice_status: 'pending', project_status: 'none', proposal_number: number, created_by: actor,
      folder_slug: folderSlug(lead.company || lead.name),
      approver_username: authority ? actor : '', approved_at: authority ? now() : '',
    }
    let created: ProposalRow
    try {
      ;[created] = await tx<ProposalRow[]>`insert into public.proposals ${tx(record)} returning *`
    } catch (err) {
      if (isUniqueViolation(err)) throw new ApiError(409, 'Proposal number is already in use.')
      throw err
    }
    const [saved] = await tx<ProposalRow[]>`
      update public.proposals set storage_path = ${proposalFolder(created)} where id = ${created.id} returning *
    `
    let note = `Proposal created for ${lead.name}`
    if (body.separate_reason.trim() !== '') {
      note += ` — separate from existing open proposal(s): ${body.separate_reason.trim()}`
    }
    await logActivity(tx, saved.id, actor, 'created', note)
    if (authority) {
      await logActivity(tx, saved.id, actor, 'approved', 'Authority creation approved')
    } else {
      await logActivity(tx, saved.id, actor, 'approval_requested', 'Submitted for authority approval')
      await notifyApprovers(tx, saved)
    }
    return saved
  })
  if (body.uploads.length > 0) {
    try {
      await saveUploads(sql, proposalFolder(p), body.uploads)
    } catch (err) {
      return withProposalId(c, err, p.id)
    }
  }
  if (!authority) return c.json(await proposalOutput(sql, p), 201)
  // Authority proposals are approved on creation and emailed at once; a failed send keeps the
  // approved draft and returns its id so the UI can open it and dispatch again.
  try {
    const sent = await sql.begin(async (tx) => {
      const locked = await findProposal(tx, p.id, true)
      const fields = await sendProposalVersion(tx, locked, actor)
      const [saved] = await tx<ProposalRow[]>`update public.proposals set ${tx(fields)} where id = ${p.id} returning *`
      return saved
    })
    return c.json(await proposalOutput(sql, sent), 201)
  } catch (err) {
    const reason = err instanceof ApiError ? err.message : 'the email could not be sent.'
    const failure = new ApiError(503, `Proposal was approved but not sent: ${reason}`, {}, err)
    return withProposalId(c, failure, p.id)
  }
})

proposals.get(`${BASE}/statuses`, async (c) => {
  proposalAccess(c)
  const rows = await sql<StatusRow[]>`select * from public.proposal_statuses order by sort_order, name`
  return c.json(rows.map((r) => fieldsOut(r, 'name slug is_system sort_order')))
})

proposals.post(`${BASE}/statuses`, async (c) => {
  proposalAccess(c)
  const raw = await readJSONBody(c, 'Invalid status.')
  if (raw !== null && (typeof raw !== 'object' || Array.isArray(raw))) throw badRequest('Invalid status.')
  const value = (raw as Record<string, unknown> | null)?.name
  if (value !== undefined && value !== null && typeof value !== 'string') throw badRequest('Invalid status.')
  const name = (value ?? '').trim()
  const slug = statusSlug(name)
  if (name === '' || Array.from(name).length > 40 || slug === '') {
    throw badRequest('A status needs a name of 1-40 characters containing letters or numbers.')
  }
  try {
    const status = await sql.begin(async (tx) => {
      const rows = await tx<StatusRow[]>`select slug, sort_order from public.proposal_statuses`
      let order = 0
      for (const row of rows) {
        if (row.slug === slug) throw badRequest('This status already exists.')
        order = Math.max(order, Math.trunc(row.sort_order))
      }
      const [created] = await tx<StatusRow[]>`
        insert into public.proposal_statuses ${tx({ name, slug, is_system: false, sort_order: order + 1 })} returning *
      `
      return created
    })
    return c.json(fieldsOut(status, 'name slug is_system sort_order'), 201)
  } catch (err) {
    if (isUniqueViolation(err)) throw badRequest('This status already exists.')
    throw err
  }
})

proposals.delete(`${BASE}/statuses/:id`, async (c) => {
  proposalAccess(c)
  await sql.begin(async (tx) => {
    const status = await findRecord<StatusRow>(tx, 'proposal_statuses', c.req.param('id'))
    if (status.is_system) throw badRequest('System statuses cannot be deleted.')
    const [{ count }] = await tx<{ count: number }[]>`
      select count(*)::int as count from public.proposals where status = ${status.slug}
    `
    if (count > 0) throw badRequest('Proposals still use this status.')
    await tx`delete from public.proposal_statuses where id = ${status.id}`
  })
  return c.body(null, 204)
})

proposals.get(`${BASE}/assignees`, async (c) => {
  proposalAccess(c)
  const role = c.req.query('role') ?? ''
  const rows = await sql`
    select u.id, u.username, u.name, u.email from public.users u join public.roles r on r.id = u.role
    where u.is_active and 'proposals' = any (r.modules) ${role ? sql`and r.name = ${role}` : sql``}
    order by u.name
  `
  return c.json(rows.map((u) => fieldsOut(u, 'username name email')))
})

async function numberCheck(c: Ctx) {
  proposalAccess(c)
  let numbers: NumberedProposal[]
  let next: string
  try {
    numbers = await allNumbers(sql)
    next = claimProposalNumber('', numbers)
  } catch (err) {
    throw internal('Could not allocate proposal number.', err)
  }
  if (!c.req.path.replace(/\/+$/, '').endsWith('/number-check')) return c.json({ proposal_number: next })
  const n = parseProposalNumber(c.req.query('number') ?? '')
  if (n === 0) return c.json({ valid: false, available: false })
  const number = formatProposalNumber(n)
  const excluded = c.req.query('exclude_id') ?? ''
  const match = numbers.find((row) => parseProposalNumber(row.proposal_number) === n && row.id !== excluded)
  if (!match) return c.json({ valid: true, available: true, proposal_number: number })
  const holder = await findProposal(sql, match.id)
  const result: Record<string, unknown> = {
    id: holder.id, company: holder.lead_name, lead_name: holder.lead_name, deal_id: null, deal_title: null,
  }
  if (holder.deal) {
    const deal = await findRecord<{ id: string; title: string }>(sql, 'deals', holder.deal)
    result.deal_id = deal.id
    result.deal_title = deal.title
  }
  return c.json({ valid: true, available: false, proposal_number: number, next_number: next, holder: result })
}

proposals.get(`${BASE}/next-number`, numberCheck)
proposals.get(`${BASE}/number-check`, numberCheck)

const UNPORTED_MESSAGES: Record<string, string> = {
  'follow-up': 'Proposal follow-up email delivery is not ported. No email was sent.',
  add: 'Manual proposal add/edit is not ported yet.',
  manual: 'Manual proposal add/edit is not ported yet.',
}

function unported(kind: string) {
  return async (c: Ctx) => {
    proposalAccess(c)
    const id = c.req.param('id')
    if (id !== undefined) await findProposal(sql, id)
    throw new ApiError(503, UNPORTED_MESSAGES[kind])
  }
}

proposals.post(`${BASE}/add`, unported('add'))

proposals.get(`${BASE}/:id`, async (c) => {
  proposalAccess(c)
  const p = await findProposal(sql, c.req.param('id'))
  return c.json(await proposalOutput(sql, p))
})

async function fetchThread(p: ProposalRow): Promise<{ messages: ThreadMessage[]; token: string }> {
  if (p.gmail_thread_id === '') return { messages: [], token: '' }
  const token = await gmailAccessToken(await proposalSender(sql, p.sender_account))
  const thread = await gmailGet<{ messages?: GmailMessage[] }>(
    token,
    `threads/${encodeURIComponent(p.gmail_thread_id)}?format=full`,
  )
  return { messages: (thread.messages ?? []).map((m) => parseGmailMessage(m, p.sender_email)), token }
}

async function syncReplies(p: ProposalRow): Promise<void> {
  if (p.gmail_thread_id === '') return
  const { messages } = await fetchThread(p)
  await sql.begin(async (tx) => {
    await tx`select id from public.proposals where id = ${p.id} for update`
    const rows = await tx<{ new_value: string }[]>`
      select new_value from public.proposal_activities where proposal = ${p.id} and type = 'client_response'
    `
    const logged = new Set(rows.map((r) => r.new_value))
    for (const message of messages) {
      if (message.is_outbound || message.gmail_id === '' || logged.has(message.gmail_id)) continue
      const record: Record<string, string | Date> = {
        proposal: p.id, type: 'client_response', description: replyDescription(message), new_value: message.gmail_id,
      }
      if (message.date !== '') record.created = parseMailDate(message.date)
      await tx`insert into public.proposal_activities ${tx(record)}`
      logged.add(message.gmail_id)
    }
  })
}

proposals.get(`${BASE}/:id/activities`, async (c) => {
  proposalAccess(c)
  const p = await findProposal(sql, c.req.param('id'))
  await syncReplies(p)
  const rows = await sql<ActivityRow[]>`
    select * from public.proposal_activities where proposal = ${p.id} order by created desc, id desc
  `
  const names = await displayNames(sql, rows.map((r) => r.actor))
  return c.json(rows.map((r) => ({
    ...fieldsOut(r, 'type actor description email_html old_value new_value created'),
    actor_name: displayName(names, r.actor),
  })))
})

function storedAttachmentNames(raw: string): string[] {
  if (raw === '') return []
  let names: unknown
  try {
    names = JSON.parse(raw)
  } catch (err) {
    throw internal('Invalid stored version attachment names.', err)
  }
  if (names === null) return []
  if (!Array.isArray(names) || names.some((n) => typeof n !== 'string')) {
    throw internal('Invalid stored version attachment names.')
  }
  return names
}

proposals.get(`${BASE}/:id/versions`, async (c) => {
  proposalAccess(c)
  const p = await findProposal(sql, c.req.param('id'))
  const rows = await sql<VersionRow[]>`
    select * from public.proposal_versions where proposal = ${p.id} order by version_number desc
  `
  const names = await displayNames(sql, rows.flatMap((v) => [v.sent_by, v.approver_username]))
  return c.json(rows.map((v) => ({
    ...fieldsOut(v, 'version_number subject body_html change_note approver_username approved_at sent_by sent_at created'),
    sent_by_name: displayName(names, v.sent_by),
    approver_name: displayName(names, v.approver_username),
    attachment_names: storedAttachmentNames(v.attachment_names),
  })))
})

type Action =
  | 'approve' | 'dispatch' | 'send' | 'reject' | 'revise' | 'revise/cancel' | 'submit-revision' | 'resubmit'
  | 'responses' | 'status' | 'schedule' | 'invoice' | 'handover' | 'project'

interface Mutation {
  tx: Tx
  p: ProposalRow
  body: ProposalInput
  user: AuthUser
  authority: boolean
  sent: boolean
  revising: boolean
  set: (fields: Partial<ProposalRow>) => void
  log: (type: string, description: string, oldValue?: string, newValue?: string) => Promise<void>
}

async function approve(m: Mutation) {
  const { p, body, user } = m
  if (m.sent || p.status === 'signed') throw badRequest('A sent or signed version cannot be re-approved.')
  m.set({ status: 'approved', approver_username: user.username, approved_at: now(), rejection_reason: '' })
  await m.log('approved', 'Approved by authority: ' + body.comment)
  if (body.auto_send === false) {
    await notify(m.tx, p.id, p.created_by, 'Proposal Approved by Authority', 'Ready for client dispatch.')
    return
  }
  m.set(await sendProposalVersion(m.tx, p, user.username))
  await notify(m.tx, p.id, p.created_by, 'Proposal Approved & Sent', `Proposal for ${p.lead_name} was approved and emailed to the client.`)
}

async function reject(m: Mutation) {
  const { p, body } = m
  if (m.sent || p.status === 'signed') throw badRequest('A sent or signed version cannot be rejected internally.')
  if (body.reason.trim() === '') throw badRequest('A rejection reason is required.')
  m.set({ status: 'rejected', rejection_reason: body.reason.trim() })
  await m.log('approval_rejected', 'Rejected by authority: ' + body.reason)
  await notify(m.tx, p.id, p.created_by, 'Proposal Revisions Requested', body.reason)
}

async function revise(m: Mutation) {
  const { tx, p, user } = m
  if (p.proposal_type !== 'system_created' || p.status === 'signed' || !m.sent) {
    throw badRequest('Only a sent, unsigned system proposal can be revised.')
  }
  const first = await findVersion(tx, p.id, 1)
  const subject = stripReplyPrefix(first ? first.subject : p.subject)
  const number = p.current_version + 1
  await tx`
    insert into public.proposal_versions ${tx({
      proposal: p.id, version_number: number, subject: 'Re: ' + subject,
      body_html: revisionEmailBody(p.lead_name, number, p.sender_name),
      previous_status: p.status, created_by: user.username,
    })}
  `
  await m.log('revision_started', `Revision v${number} started`, p.status, String(number))
  m.set({ current_version: number, status: 'draft', approver_username: '', approved_at: '', rejection_reason: '' })
}

async function cancelRevision(m: Mutation) {
  const { tx, p } = m
  if (!m.revising) throw badRequest('No revision in progress.')
  const version = await findVersion(tx, p.id, p.current_version)
  const previous = await findVersion(tx, p.id, p.current_version - 1)
  if (!version || !previous) throw notFound(LOOKUP_ERROR)
  if (previous.sent_at === '') throw badRequest('Previous version was not sent.')
  m.set({
    status: version.previous_status || 'sent',
    approver_username: previous.approver_username,
    approved_at: previous.approved_at,
    rejection_reason: '',
    current_version: p.current_version - 1,
  })
  await tx`delete from public.proposal_versions where id = ${version.id}`
  await m.log('revision_discarded', 'Revision discarded — restored last sent snapshot', '', String(version.version_number))
}

async function submitRevision(m: Mutation) {
  const { tx, p, body, user } = m
  if (!m.revising || p.status !== 'draft') throw badRequest('No drafted revision to submit.')
  if (body.change_note.trim() === '' || body.body_html.trim() === '' || body.deadline === null) {
    throw badRequest('A change note, message, and future deadline are required.')
  }
  const deadline = parseProposalDate(body.deadline)
  if (!deadline || deadline.getTime() <= Date.now()) throw badRequest('The response deadline must be in the future.')
  validateSchedule(body.deadline, body.reminder_date ?? '')
  const version = await findVersion(tx, p.id, p.current_version)
  if (!version) throw notFound(LOOKUP_ERROR)
  await tx`
    update public.proposal_versions set change_note = ${body.change_note.trim()}, body_html = ${body.body_html}
    where id = ${version.id}
  `
  m.set({ deadline: body.deadline, reminder_date: body.reminder_date ?? '', reminder_sent: false })
  const number = String(p.current_version)
  if (m.authority) {
    m.set({ status: 'approved', approver_username: user.username, approved_at: now(), rejection_reason: '' })
    await m.log('approved', 'Revision approved by authority: ' + body.change_note, '', number)
    m.set(await sendProposalVersion(tx, p, user.username))
    return
  }
  m.set({ status: 'pending_approval' })
  await m.log('approval_requested', 'Revision submitted for authority approval: ' + body.change_note, '', number)
  await notifyApprovers(tx, p)
}

async function resubmit(m: Mutation) {
  const { tx, p, body } = m
  if (p.status !== 'rejected' || m.sent) throw badRequest('Only rejected, unsent proposals can be resubmitted.')
  if (body.uploads.length > 0) await saveUploads(tx, proposalFolder(p), body.uploads)
  m.set({ status: 'pending_approval', rejection_reason: '', approver_username: '', approved_at: '' })
  await m.log('approval_requested', 'Resubmitted for authority approval after revisions')
  await notifyApprovers(tx, p)
}

async function changeStatus(m: Mutation, action: 'status' | 'responses') {
  const { tx, p, body } = m
  if (action === 'responses') {
    if (body.description.trim() === '') throw badRequest('A client response is required.')
    await m.log('client_response', body.description)
    if (body.status === '') return
    if (body.status === 'signed') throw badRequest('Use the status control to assign invoicing when marking Signed.')
  }
  const old = p.status
  if (body.status !== old && m.revising) throw badRequest('Send or discard the current revision before changing status.')
  const known = await tx`select 1 from public.proposal_statuses where slug = ${body.status}`
  if (known.length === 0) throw badRequest('Unknown proposal status.')
  if (body.status !== old && WORKFLOW_STATUSES.includes(body.status)) {
    throw badRequest('Use approval, rejection, revision, resubmission, or dispatch for workflow statuses.')
  }
  let kind = 'status_change'
  let oldValue = old
  let newValue = body.status
  if (body.status === 'signed') {
    const assignee = body.assigned_accounts_user.trim() || p.assigned_accounts_user
    await resolveAssignee(tx, assignee)
    if (old === body.status && assignee === p.assigned_accounts_user) throw badRequest('No proposal changes.')
    if (old === body.status) {
      kind = 'handover'
      oldValue = p.assigned_accounts_user
      newValue = assignee
    }
    m.set({ assigned_accounts_user: assignee })
    await notify(tx, p.id, assignee, 'Proposal Assigned for Invoicing', 'You are handling invoicing for ' + p.lead_name)
  } else if (old === body.status) {
    throw badRequest('Proposal is already in that status.')
  }
  m.set({ status: body.status })
  await m.log(kind, '', oldValue, newValue)
}

async function schedule(m: Mutation) {
  const { p, body } = m
  if (body.deadline === '' || body.reminder_date === '') throw badRequest('Schedule dates must be valid timestamps.')
  let end = p.deadline
  let reminder = p.reminder_date
  let endChanged = false
  let reminderChanged = false
  if (body.deadline !== null) {
    endChanged = !sameProposalDate(end, body.deadline)
    end = body.deadline
  }
  if (body.reminder_date !== null) {
    reminderChanged = !sameProposalDate(reminder, body.reminder_date)
    reminder = body.reminder_date
  }
  if (!endChanged && !reminderChanged) throw badRequest('No schedule changes detected.')
  validateSchedule(end, reminder)
  m.set({ deadline: end, reminder_date: reminder })
  if (reminderChanged) m.set({ reminder_sent: false })
  if (endChanged && p.status === 'expired') {
    const at = parseProposalDate(end)
    if (at && at.getTime() > Date.now()) {
      if (m.revising) throw badRequest('Discard or send the revision before reopening.')
      m.set({ status: 'sent' })
      await m.log('status_change', 'Deadline extended — proposal re-opened', 'expired', 'sent')
    }
  }
  await m.log('schedule_updated', `Deadline: ${end}; reminder: ${reminder}`)
}

async function handover(m: Mutation) {
  const { tx, p, body } = m
  const assignee = body.assignee.trim()
  await resolveAssignee(tx, assignee)
  const old = p.assigned_accounts_user || p.created_by
  if (old === assignee) throw badRequest('Proposal is already handled by this team member.')
  m.set({ assigned_accounts_user: assignee })
  await m.log('handover', 'Proposal handed over', old, assignee)
  await notify(tx, p.id, assignee, 'Proposal Handed Over to You', 'You are now handling ' + p.lead_name)
}

async function invoice(m: Mutation) {
  const { p, body, user } = m
  if (user.username !== p.assigned_accounts_user) assertAdmin(user)
  if (p.status !== 'signed') throw badRequest('Invoice can only be managed for a signed proposal.')
  const old = p.invoice_status
  const index = INVOICE_STEPS.indexOf(old)
  if (index < 0 || INVOICE_STEPS.indexOf(body.invoice_status) !== index + 1) {
    throw badRequest('Invoice must advance exactly one step: pending, generated, sent, completed.')
  }
  m.set({ invoice_status: body.invoice_status })
  await m.log('invoice_update', '', old, body.invoice_status)
}

async function project(m: Mutation) {
  const { tx, p, body } = m
  if (p.invoice_status !== 'completed') {
    throw badRequest('A project manager can only be assigned after the invoice is completed.')
  }
  await resolveAssignee(tx, body.project_manager)
  m.set({ project_manager: body.project_manager, project_status: 'kickoff' })
  await m.log('project_assigned', 'Project kickoff assigned to ' + body.project_manager, '', body.project_manager)
  await notify(tx, p.id, body.project_manager, 'Project Kickoff Assigned', `Project for ${p.lead_name} was assigned to you.`)
}

async function dispatch(m: Mutation) {
  if (m.p.status !== 'approved' || m.sent) throw badRequest('Only an approved, unsent version can be dispatched.')
  m.set(await sendProposalVersion(m.tx, m.p, m.user.username))
}

const ACTIONS: Record<Action, (m: Mutation) => Promise<void>> = {
  approve,
  dispatch,
  send: dispatch,
  reject,
  revise,
  'revise/cancel': cancelRevision,
  'submit-revision': submitRevision,
  resubmit,
  responses: (m) => changeStatus(m, 'responses'),
  status: (m) => changeStatus(m, 'status'),
  schedule,
  invoice,
  handover,
  project,
}

function mutation(action: Action) {
  return async (c: Ctx) => {
    const user = proposalAccess(c)
    const body = await bindProposal(c)
    if (body.uploads.length > 0 && action !== 'resubmit') throw badRequest('Use the attachment upload route for proposal files.')
    const authority = hasModule(user, 'proposal_approval')
    const saved = await sql.begin(async (tx) => {
      const p = await findProposal(tx, c.req.param('id') ?? '', true)
      if ((action === 'approve' || action === 'reject') && !authority) {
        throw forbidden('Only Proposal Approval authority can review proposals.')
      }
      const sent = await isProposalSent(tx, p)
      const patch: Partial<ProposalRow> = {}
      await ACTIONS[action]({
        tx, p, body, user, authority, sent,
        revising: p.current_version > 1 && !sent,
        set: (fields) => {
          Object.assign(p, fields)
          Object.assign(patch, fields)
        },
        log: (type, description, oldValue = '', newValue = '') =>
          logActivity(tx, p.id, user.username, type, description, oldValue, newValue),
      })
      if (Object.keys(patch).length === 0) patch.status = p.status
      const [row] = await tx<ProposalRow[]>`update public.proposals set ${tx(patch)} where id = ${p.id} returning *`
      return row
    })
    return c.json(await proposalOutput(sql, saved))
  }
}

for (const action of ['approve', 'dispatch', 'send', 'reject', 'revise', 'revise/cancel', 'submit-revision', 'resubmit', 'responses'] as const) {
  proposals.post(`${BASE}/:id/${action}`, mutation(action))
}
for (const action of ['status', 'schedule', 'invoice', 'handover', 'project'] as const) {
  proposals.patch(`${BASE}/:id/${action}`, mutation(action))
}

proposals.patch(`${BASE}/:id/manual`, unported('manual'))
proposals.post(`${BASE}/:id/follow-up`, unported('follow-up'))

proposals.post(`${BASE}/:id/attachments`, async (c) => {
  const user = proposalAccess(c)
  const p = await findProposal(sql, c.req.param('id'))
  const body = await bindProposal(c)
  if (body.uploads.length === 0) throw badRequest('At least one attachment is required.')
  await saveUploads(sql, proposalFolder(p), body.uploads)
  try {
    await logActivity(sql, p.id, user.username, 'created', 'Proposal attachments replaced')
  } catch (err) {
    throw internal('Attachment saved but activity could not be recorded.', err)
  }
  return c.json(await proposalOutput(sql, p))
})

proposals.delete(`${BASE}/:id/attachments/:filename`, async (c) => {
  const user = proposalAccess(c)
  const p = await findProposal(sql, c.req.param('id'))
  const name = c.req.param('filename')
  if (!isSafeFilename(name)) throw badRequest('Invalid attachment filename.')
  const folder = proposalFolder(p)
  if (!(await attachmentNames(sql, folder)).includes(name)) throw notFound('Attachment not found.')
  await removeFiles(BUCKETS.proposals, [attachmentKey(folder, name)])
  try {
    await logActivity(sql, p.id, user.username, 'status_change', 'Removed attachment file: ' + name)
  } catch (err) {
    throw internal('Attachment deleted but activity could not be recorded.', err)
  }
  return c.json(await proposalOutput(sql, p))
})

proposals.get(`${BASE}/:id/saved-attachments/:filename`, async (c) => {
  proposalAccess(c)
  const p = await findProposal(sql, c.req.param('id'))
  const name = c.req.param('filename')
  if (!isSafeFilename(name)) throw badRequest('Invalid attachment filename.')
  const blob = await downloadFile(BUCKETS.proposals, attachmentKey(proposalFolder(p), name))
  if (!blob) throw notFound('Attachment not found.')
  return serveFile(blob, name)
})

proposals.get(`${BASE}/:id/thread`, async (c) => {
  proposalAccess(c)
  const p = await findProposal(sql, c.req.param('id'))
  return c.json((await fetchThread(p)).messages)
})

proposals.get(`${BASE}/:id/thread/:message/attachments/:attachment`, async (c) => {
  proposalAccess(c)
  const p = await findProposal(sql, c.req.param('id'))
  const { messages, token } = await fetchThread(p)
  const messageId = c.req.param('message')
  const attachmentId = c.req.param('attachment')
  // Ownership is checked against this proposal's thread before any Gmail attachment is read.
  const attachment = messages.find((m) => m.gmail_id === messageId)?.attachments.find((a) => a.attachment_id === attachmentId)
  if (!attachment) throw notFound('Attachment does not belong to this proposal thread.')
  const body = await gmailGet<{ data?: string }>(
    token,
    `messages/${encodeURIComponent(messageId)}/attachments/${encodeURIComponent(attachmentId)}`,
  )
  let data: Uint8Array<ArrayBuffer>
  try {
    data = decodeBase64URL(body.data ?? '')
  } catch (err) {
    throw internal('Invalid Gmail attachment encoding.', err)
  }
  return new Response(data, {
    status: 200,
    headers: {
      'Content-Type': attachment.mime_type || 'application/octet-stream',
      'Content-Disposition': contentDisposition('attachment', attachment.filename),
    },
  })
})

proposals.post('/api/internal/cron/proposal-reminders', requireCronSecret, (c) => {
  runInBackground('proposal reminders', runReminderCycle)
  return c.json({ ok: true }, 202)
})
