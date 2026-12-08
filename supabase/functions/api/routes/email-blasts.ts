import { Hono } from 'hono'
import { type AppEnv, assertModule, currentUser, requireAuth } from '../../_shared/auth.ts'
import { requireCronSecret, runInBackground } from '../../_shared/cron.ts'
import { type Db, isUUID, sql } from '../../_shared/db.ts'
import { badRequest, internal, notFound } from '../../_shared/http.ts'
import { bindJSON, fields } from '../../_shared/email/bind.ts'
import { runDueEmailBlasts } from '../../_shared/email/blast-worker.ts'
import {
  BATCH_DELAY_DEFAULT,
  BATCH_SIZE_DEFAULT,
  BLAST_STATUSES,
  emailBlastLeadOutput,
  type EmailBlastLeadRow,
  emailBlastOutput,
  type EmailBlastRow,
  emailBlastSendValidation,
} from '../../_shared/email/blasts.ts'
import { type EmailCSVRow, fileExtension, trimSpace, validateEmailCSV } from '../../_shared/email/csv.ts'
import { chunks, skipLeadOutreachSync } from '../../_shared/email/list-db.ts'
import { readEmailCSVUpload } from '../../_shared/email/upload.ts'

const NOT_FOUND = 'Email blast not found.'

async function findBlast(db: Db, id: string, lock = false): Promise<EmailBlastRow | null> {
  if (!isUUID(id)) return null
  const [row] = lock
    ? await db<EmailBlastRow[]>`select * from public.email_blasts where id = ${id} for update`
    : await db<EmailBlastRow[]>`select * from public.email_blasts where id = ${id}`
  return row ?? null
}

async function existingLeadEmails(): Promise<Set<string>> {
  const rows = await sql<{ email: string }[]>`select email from public.leads where email <> ''`
  const emails = new Set<string>()
  for (const { email } of rows) {
    const address = trimSpace(email).toLowerCase()
    if (address !== '') emails.add(address)
  }
  return emails
}

async function leadIdsByEmail(db: Db, emails: string[]): Promise<Map<string, string>> {
  const ids = new Map<string, string>()
  for (const chunk of chunks([...new Set(emails)])) {
    const rows = await db<{ id: string; email: string }[]>`select id, email from public.leads where email in ${db(chunk)}`
    for (const row of rows) ids.set(row.email, row.id)
  }
  return ids
}

const validRows = (rows: EmailCSVRow[]) => rows.filter((row) => row.valid)

export const emailBlasts = new Hono<AppEnv>({ strict: false })

emailBlasts.get('/api/email-blasts', requireAuth, async (c) => {
  assertModule(currentUser(c), 'email_blasts')
  try {
    const rows = await sql<EmailBlastRow[]>`select * from public.email_blasts order by created desc`
    return c.json(rows.map(emailBlastOutput))
  } catch (err) {
    throw internal('Failed to load email blasts.', err)
  }
})

emailBlasts.post('/api/email-blasts', requireAuth, async (c) => {
  const user = assertModule(currentUser(c), 'email_blasts')
  const message = 'Invalid email blast.'
  const input = fields(await bindJSON(c, message), message)
  const name = trimSpace(input.string('name'))
  const subject = trimSpace(input.string('subject'))
  const bodyHTML = input.string('body_html')
  const bodyText = input.string('body_text')
  const senderId = trimSpace(input.string('sender_account_id'))
  const batchInput = input.int('batch_size')
  const delayInput = input.int('delay_between_batches')
  if (name === '' || subject === '' || bodyHTML === '' || senderId === '') {
    throw badRequest('Name, subject, body, and sender account are required.')
  }
  const [sender] = isUUID(senderId)
    ? await sql<{ id: string; name: string; email: string }[]>`select id, "name", email from public.sender_accounts where id = ${senderId}`
    : []
  if (!sender) throw notFound('Sender account not found.')
  let batchSize = BATCH_SIZE_DEFAULT
  if (batchInput !== null) {
    if (batchInput < 1 || batchInput > 1000) throw badRequest('Batch size must be between 1 and 1000.')
    batchSize = batchInput
  }
  let delay = BATCH_DELAY_DEFAULT
  if (delayInput !== null) {
    if (delayInput < 0 || delayInput > 86400) throw badRequest('Batch delay must be between 0 and 86400 seconds.')
    delay = delayInput
  }
  try {
    const [row] = await sql<EmailBlastRow[]>`
      insert into public.email_blasts ${sql({
        name,
        subject,
        body_html: bodyHTML,
        body_text: bodyText,
        sender_name: sender.name,
        sender_email: sender.email,
        sender_account: sender.id,
        batch_size: batchSize,
        delay_between_batches: delay,
        status: 'draft',
        total_recipients: 0,
        total_sent: 0,
        total_failed: 0,
        created_by: user.username,
      })}
      returning *
    `
    return c.json(emailBlastOutput(row), 201)
  } catch {
    throw badRequest('Could not create email blast.')
  }
})

emailBlasts.get('/api/email-blasts/:id', requireAuth, async (c) => {
  assertModule(currentUser(c), 'email_blasts')
  const blast = await findBlast(sql, c.req.param('id'))
  if (!blast) throw notFound(NOT_FOUND)
  return c.json(emailBlastOutput(blast))
})

emailBlasts.get('/api/email-blasts/:id/leads', requireAuth, async (c) => {
  assertModule(currentUser(c), 'email_blasts')
  const blast = await findBlast(sql, c.req.param('id'))
  if (!blast) throw notFound(NOT_FOUND)
  try {
    const rows = await sql<EmailBlastLeadRow[]>`
      select * from public.email_blast_leads where campaign = ${blast.id} order by seq
    `
    return c.json(rows.map(emailBlastLeadOutput))
  } catch (err) {
    throw internal('Failed to load email blast recipients.', err)
  }
})

emailBlasts.patch('/api/email-blasts/:id/status', requireAuth, async (c) => {
  assertModule(currentUser(c), 'email_blasts')
  const blast = await findBlast(sql, c.req.param('id'))
  if (!blast) throw notFound(NOT_FOUND)
  const message = 'Invalid status update.'
  const status = fields(await bindJSON(c, message), message).string('status')
  if (!(BLAST_STATUSES as readonly string[]).includes(status)) {
    throw badRequest('Status must be draft, sending, completed, or failed.')
  }
  let row: EmailBlastRow | undefined
  try {
    row = await sql.begin(async (tx) => {
      const [updated] = await tx<EmailBlastRow[]>`
        update public.email_blasts set status = ${status} where id = ${blast.id} returning *
      `
      if (status !== 'sending') await tx`delete from public.email_blast_jobs where blast = ${blast.id}`
      return updated
    })
  } catch (err) {
    throw internal('Could not update email blast status.', err)
  }
  if (!row) throw notFound(NOT_FOUND)
  return c.json(emailBlastOutput(row))
})

emailBlasts.delete('/api/email-blasts/:id', requireAuth, async (c) => {
  assertModule(currentUser(c), 'email_blasts')
  const blast = await findBlast(sql, c.req.param('id'))
  if (!blast) throw notFound(NOT_FOUND)
  if (blast.status === 'sending') throw badRequest('Cannot delete a blast that is currently sending.')
  try {
    await sql.begin(async (tx) => {
      await tx`delete from public.email_blast_leads where campaign = ${blast.id}`
      await tx`delete from public.email_blasts where id = ${blast.id}`
    })
  } catch (err) {
    throw internal('Could not delete email blast.', err)
  }
  return c.body(null, 204)
})

emailBlasts.post('/api/email/validate-csv', requireAuth, async (c) => {
  assertModule(currentUser(c), 'email_blasts')
  const upload = await readEmailCSVUpload(c)
  if (fileExtension(upload.filename).toLowerCase() !== '.csv') throw badRequest('Only CSV files are accepted.')
  let existing: Set<string>
  try {
    existing = await existingLeadEmails()
  } catch (err) {
    throw internal('Could not check existing leads.', err)
  }
  return c.json(validateEmailCSV(upload.content, existing))
})

emailBlasts.post('/api/email/import-csv', requireAuth, async (c) => {
  assertModule(currentUser(c), 'email_blasts')
  const upload = await readEmailCSVUpload(c)
  let existing: Set<string>
  try {
    existing = await existingLeadEmails()
  } catch (err) {
    throw internal('Could not check existing leads.', err)
  }
  const preview = validateEmailCSV(upload.content, existing)
  const source = (c.req.query('source') ?? '').trim() || 'csv_import'
  const leads = validRows(preview.rows).map((row) => ({
    name: row.name,
    email: row.email,
    company: row.company ?? '',
    source,
    status: 'new',
  }))
  try {
    await sql.begin(async (tx) => {
      await skipLeadOutreachSync(tx)
      for (const chunk of chunks(leads)) await tx`insert into public.leads ${tx(chunk)}`
    })
  } catch (err) {
    throw internal('Could not import CSV leads.', err)
  }
  return c.json({ imported: leads.length, skipped: preview.invalid_count + preview.duplicate_count })
})

emailBlasts.post('/api/email/campaigns/:campaign_id/attach-csv', requireAuth, async (c) => {
  assertModule(currentUser(c), 'email_blasts')
  const blast = await findBlast(sql, c.req.param('campaign_id'))
  if (!blast) throw notFound(NOT_FOUND)
  const upload = await readEmailCSVUpload(c)
  const preview = validateEmailCSV(upload.content, null)
  const rows = validRows(preview.rows)
  try {
    await sql.begin(async (tx) => {
      const locked = await findBlast(tx, blast.id, true)
      if (!locked) throw new Error('email blast disappeared')
      const leadIds = await leadIdsByEmail(tx, rows.map((row) => row.email))
      const recipients = rows.map((row) => ({
        campaign: blast.id,
        lead: leadIds.get(row.email) ?? null,
        name: row.name,
        email: row.email,
        sent: false,
        failed: false,
      }))
      for (const chunk of chunks(recipients)) await tx`insert into public.email_blast_leads ${tx(chunk)}`
      await tx`update public.email_blasts set total_recipients = ${recipients.length} where id = ${blast.id}`
    })
  } catch (err) {
    throw internal('Could not attach CSV recipients.', err)
  }
  return c.json({ added: rows.length, skipped: preview.invalid_count })
})

emailBlasts.post('/api/email/send', requireAuth, async (c) => {
  assertModule(currentUser(c), 'email_blasts')
  const message = 'Invalid send request.'
  const input = fields(await bindJSON(c, message), message)
  const campaignId = trimSpace(input.string('campaign_id'))
  const dryRun = input.bool('dry_run') ?? false
  const rerun = input.bool('rerun') ?? false

  const total = await sql.begin(async (tx) => {
    const blast = await findBlast(tx, campaignId, true)
    if (!blast) throw notFound(NOT_FOUND)
    let recipients: number
    try {
      const [count] = await tx<{ n: number }[]>`
        select count(*)::int as n from public.email_blast_leads where campaign = ${blast.id}
      `
      recipients = count.n
    } catch (err) {
      throw internal('Could not load email blast recipients.', err)
    }
    const problem = emailBlastSendValidation(blast.status, dryRun, rerun, recipients)
    if (problem) throw badRequest(problem)
    try {
      if (rerun && !dryRun) {
        await tx`
          update public.email_blast_leads set sent = false, failed = false, error_message = '', sent_at = ''
          where campaign = ${blast.id}
        `
        await tx`update public.email_blasts set total_sent = 0, total_failed = 0, sent_at = '' where id = ${blast.id}`
      }
      await tx`update public.email_blasts set status = ${dryRun ? 'draft' : 'sending'} where id = ${blast.id}`
      if (dryRun) {
        await tx`delete from public.email_blast_jobs where blast = ${blast.id}`
      } else {
        await tx`
          insert into public.email_blast_jobs (blast, last_seq)
          select ${blast.id}, coalesce(max(seq), 0) from public.email_blast_leads where campaign = ${blast.id}
          on conflict (blast) do update set next_index = 0, run_sent = 0, run_failed = 0, next_batch_at = now(),
            lease_token = null, lease_until = null, last_seq = excluded.last_seq
        `
      }
    } catch (err) {
      throw internal('Could not start email blast.', err)
    }
    return recipients
  })

  if (dryRun) console.log(`[DRY RUN] Email blast ${campaignId}: would send to ${total} recipients`)
  else runInBackground(`email blast ${campaignId}`, () => runDueEmailBlasts(campaignId))
  return c.json({ message: 'Email blast started', dry_run: dryRun, total_recipients: total })
})

emailBlasts.post('/api/internal/cron/email-blasts', requireCronSecret, (c) => {
  runInBackground('email blast cron', () => runDueEmailBlasts())
  return c.json({ ok: true }, 202)
})
