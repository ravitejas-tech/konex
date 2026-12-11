import { Hono } from 'hono'
import { type AppEnv, currentUser, requireAuth } from '../../_shared/auth.ts'
import { requireCronSecret, runInBackground } from '../../_shared/cron.ts'
import { type Db, isUUID, sql, transaction } from '../../_shared/db.ts'
import { buildEmailBlastMime, sendGmail } from '../../_shared/gmail.ts'
import { ApiError, badRequest, internal, notFound } from '../../_shared/http.ts'
import { resolveAttachments, storedAttachments } from '../../_shared/email/attachments.ts'
import { downloadAttachments, removeUnusedAttachments } from '../../_shared/email/attachment-storage.ts'
import { bindJSON, fields } from '../../_shared/email/bind.ts'
import { contactVariables, runDueEmailBlasts } from '../../_shared/email/blast-worker.ts'
import {
  BLAST_STATUSES,
  campaignFields,
  emailBlastLeadOutput,
  type EmailBlastLeadRow,
  emailBlastOutput,
  type EmailBlastRow,
  emailBlastSendValidation,
  pauseValidation,
  recipientVariables,
  resumeValidation,
} from '../../_shared/email/blasts.ts'
import {
  chunks,
  type ContactRow,
  containsPattern,
  dedupeByEmail,
  orderByIds,
  parseRecipientSelection,
  type RecipientSelection,
} from '../../_shared/email/recipients.ts'
import { senderAccessToken, senderTokenApiError } from '../../_shared/email/sender-token.ts'

const NOT_FOUND = 'Campaign not found.'

async function findBlast(db: Db, id: string, owner: string, lock = false): Promise<EmailBlastRow | null> {
  if (!isUUID(id)) return null
  const [row] = lock
    ? await db<EmailBlastRow[]>`select * from public.email_blasts where id = ${id} and owner = ${owner} for update`
    : await db<EmailBlastRow[]>`select * from public.email_blasts where id = ${id} and owner = ${owner}`
  return row ?? null
}

async function findSenderAccount(db: Db, id: string, owner: string): Promise<{ id: string; name: string; email: string }> {
  const [sender] = isUUID(id)
    ? await db<{ id: string; name: string; email: string }[]>`
        select id, "name", email from public.sender_accounts where id = ${id} and owner = ${owner}
      `
    : []
  if (!sender) throw notFound('Sender account not found.')
  return sender
}

async function pauseBlast(id: string, owner: string): Promise<EmailBlastRow> {
  return await transaction(async (tx) => {
    const blast = await findBlast(tx, id, owner, true)
    if (!blast) throw notFound(NOT_FOUND)
    const problem = pauseValidation(blast.status)
    if (problem) throw badRequest(problem)
    const [row] = await tx<EmailBlastRow[]>`update public.email_blasts set status = 'paused' where id = ${blast.id} returning *`
    return row
  })
}

async function resumeBlast(id: string, owner: string): Promise<EmailBlastRow> {
  const row = await transaction(async (tx) => {
    const blast = await findBlast(tx, id, owner, true)
    if (!blast) throw notFound(NOT_FOUND)
    const problem = resumeValidation(blast.status)
    if (problem) throw badRequest(problem)
    const [updated] = await tx<EmailBlastRow[]>`
      update public.email_blasts set status = 'sending', error_message = '' where id = ${blast.id} returning *
    `
    await tx`
      insert into public.email_blast_jobs (blast, last_seq)
      select ${blast.id}, coalesce(max(seq), 0) from public.email_blast_leads where campaign = ${blast.id}
      on conflict (blast) do nothing
    `
    return updated
  })
  runInBackground(`email blast ${row.id}`, () => runDueEmailBlasts(row.id))
  return row
}

async function selectedContacts(db: Db, selection: RecipientSelection, owner: string): Promise<ContactRow[]> {
  if (selection.all) {
    const pattern = containsPattern(selection.search)
    const matches = selection.search === ''
      ? db`true`
      : db`(l."name" ilike ${pattern} or l.email ilike ${pattern} or l.company ilike ${pattern})`
    return await db<ContactRow[]>`
      select l.id, l."name", l.email from public.leads l where l.owner = ${owner} and ${matches} order by l.created, l.id
    `
  }
  const rows: ContactRow[] = []
  for (const chunk of chunks(selection.ids)) {
    rows.push(...await db<ContactRow[]>`select id, "name", email from public.leads where owner = ${owner} and id in ${db(chunk)}`)
  }
  return orderByIds(rows, selection.ids)
}

export const emailBlasts = new Hono<AppEnv>({ strict: false })

emailBlasts.get('/api/email-blasts', requireAuth, async (c) => {
  const user = currentUser(c)
  try {
    const rows = await sql<EmailBlastRow[]>`select * from public.email_blasts where owner = ${user.id} order by created desc`
    return c.json(rows.map(emailBlastOutput))
  } catch (err) {
    throw internal('Failed to load campaigns.', err)
  }
})

emailBlasts.post('/api/email-blasts', requireAuth, async (c) => {
  const user = currentUser(c)
  const values = campaignFields(await bindJSON(c, 'Invalid campaign.'), true)
  const sender = await findSenderAccount(sql, values.sender_account_id!, user.id)
  const attachments = await resolveAttachments(sql, user.id, values.attachments ?? [])
  try {
    const [row] = await sql<EmailBlastRow[]>`
      insert into public.email_blasts ${sql({
        name: values.name!,
        subject: values.subject!,
        body_html: values.body_html!,
        body_text: values.body_text!,
        sender_name: sender.name,
        sender_email: sender.email,
        sender_account: sender.id,
        batch_size: values.batch_size!,
        delay_between_batches: values.delay_between_batches!,
        status: 'draft',
        total_recipients: 0,
        total_sent: 0,
        total_failed: 0,
        created_by: user.username,
        owner: user.id,
        attachments: sql.json(attachments),
      })}
      returning *
    `
    return c.json(emailBlastOutput(row), 201)
  } catch (err) {
    throw internal('Could not create campaign.', err)
  }
})

emailBlasts.get('/api/email-blasts/:id', requireAuth, async (c) => {
  const user = currentUser(c)
  const id = c.req.param('id')
  const [row] = isUUID(id)
    ? await sql<(EmailBlastRow & { next_batch_at: Date | null })[]>`
        select b.*, j.next_batch_at
        from public.email_blasts b
        left join public.email_blast_jobs j on j.blast = b.id
        where b.id = ${id} and b.owner = ${user.id}
      `
    : []
  if (!row) throw notFound(NOT_FOUND)
  return c.json({ ...emailBlastOutput(row), next_batch_at: row.next_batch_at ? new Date(row.next_batch_at).toISOString() : null })
})

emailBlasts.patch('/api/email-blasts/:id', requireAuth, async (c) => {
  const user = currentUser(c)
  const values = campaignFields(await bindJSON(c, 'Invalid campaign update.'), false)
  const row = await transaction(async (tx) => {
    const blast = await findBlast(tx, c.req.param('id'), user.id, true)
    if (!blast) throw notFound(NOT_FOUND)
    if (blast.status !== 'draft') throw badRequest('Only drafts can be edited.')
    const changes: Record<string, unknown> = {}
    for (const key of ['name', 'subject', 'body_html', 'body_text', 'batch_size', 'delay_between_batches'] as const) {
      if (values[key] !== undefined) changes[key] = values[key]
    }
    if (values.sender_account_id !== undefined) {
      const sender = await findSenderAccount(tx, values.sender_account_id, user.id)
      changes.sender_account = sender.id
      changes.sender_name = sender.name
      changes.sender_email = sender.email
    }
    if (values.attachments !== undefined) {
      changes.attachments = tx.json(await resolveAttachments(tx, user.id, values.attachments))
    }
    if (Object.keys(changes).length === 0) return blast
    const [updated] = await tx<EmailBlastRow[]>`update public.email_blasts set ${tx(changes)} where id = ${blast.id} returning *`
    return updated
  })
  return c.json(emailBlastOutput(row))
})

emailBlasts.get('/api/email-blasts/:id/leads', requireAuth, async (c) => {
  const blast = await findBlast(sql, c.req.param('id'), currentUser(c).id)
  if (!blast) throw notFound(NOT_FOUND)
  try {
    const rows = await sql<EmailBlastLeadRow[]>`
      select * from public.email_blast_leads where campaign = ${blast.id} order by seq
    `
    return c.json(rows.map(emailBlastLeadOutput))
  } catch (err) {
    throw internal('Failed to load campaign recipients.', err)
  }
})

emailBlasts.patch('/api/email-blasts/:id/status', requireAuth, async (c) => {
  const user = currentUser(c)
  const id = c.req.param('id')
  const message = 'Invalid status update.'
  const status = fields(await bindJSON(c, message), message).string('status')
  if (!(BLAST_STATUSES as readonly string[]).includes(status)) {
    throw badRequest('Status must be draft, sending, paused, completed, or failed.')
  }
  if (status === 'paused') return c.json(emailBlastOutput(await pauseBlast(id, user.id)))
  if (status === 'sending') return c.json(emailBlastOutput(await resumeBlast(id, user.id)))

  const row = await transaction(async (tx) => {
    const blast = await findBlast(tx, id, user.id, true)
    if (!blast) throw notFound(NOT_FOUND)
    const [updated] = await tx<EmailBlastRow[]>`
      update public.email_blasts set status = ${status} where id = ${blast.id} returning *
    `
    await tx`delete from public.email_blast_jobs where blast = ${blast.id}`
    return updated
  })
  return c.json(emailBlastOutput(row))
})

emailBlasts.delete('/api/email-blasts/:id', requireAuth, async (c) => {
  const blast = await findBlast(sql, c.req.param('id'), currentUser(c).id)
  if (!blast) throw notFound(NOT_FOUND)
  if (blast.status === 'sending') throw badRequest('Cannot delete a campaign that is currently sending. Pause it first.')
  try {
    await transaction(async (tx) => {
      await tx`delete from public.email_blast_leads where campaign = ${blast.id}`
      await tx`delete from public.email_blasts where id = ${blast.id}`
    })
  } catch (err) {
    throw internal('Could not delete campaign.', err)
  }
  return c.body(null, 204)
})

emailBlasts.post('/api/email/campaigns/:id/recipients', requireAuth, async (c) => {
  const user = currentUser(c)
  const id = c.req.param('id')
  const message = 'Invalid recipients request.'
  const selection = parseRecipientSelection(await bindJSON(c, message), message)
  if (typeof selection === 'string') throw badRequest(selection)
  const total = await transaction(async (tx) => {
    const blast = await findBlast(tx, id, user.id, true)
    if (!blast) throw notFound(NOT_FOUND)
    if (blast.status !== 'draft') throw badRequest('Recipients can only be changed while the campaign is a draft.')
    const contacts = dedupeByEmail(await selectedContacts(tx, selection, user.id))
    await tx`delete from public.email_blast_leads where campaign = ${blast.id}`
    for (const chunk of chunks(contacts)) {
      const rows = chunk.map((contact) => ({ campaign: blast.id, lead: contact.id, name: contact.name, email: contact.email }))
      await tx`insert into public.email_blast_leads ${tx(rows)}`
    }
    await tx`update public.email_blasts set total_recipients = ${contacts.length} where id = ${blast.id}`
    return contacts.length
  })
  return c.json({ total_recipients: total })
})

emailBlasts.post('/api/email/campaigns/:id/pause', requireAuth, async (c) => {
  return c.json(emailBlastOutput(await pauseBlast(c.req.param('id'), currentUser(c).id)))
})

emailBlasts.post('/api/email/campaigns/:id/resume', requireAuth, async (c) => {
  return c.json(emailBlastOutput(await resumeBlast(c.req.param('id'), currentUser(c).id)))
})

emailBlasts.post('/api/email/campaigns/:id/test', requireAuth, async (c) => {
  const user = currentUser(c)
  const blast = await findBlast(sql, c.req.param('id'), user.id)
  if (!blast) throw notFound(NOT_FOUND)
  if (!blast.sender_account) throw badRequest('Choose a sender account for this campaign first.')
  const [first] = await sql<{ name: string; email: string; lead: string | null }[]>`
    select "name", email, lead from public.email_blast_leads where campaign = ${blast.id} order by seq limit 1
  `
  const variables = first
    ? await contactVariables(sql, first)
    : recipientVariables({ name: user.name || user.username, email: user.email }, null)
  const token = await senderAccessToken(blast.sender_account).catch((err) => {
    throw senderTokenApiError(err)
  })
  const files = await downloadAttachments(storedAttachments(blast.attachments)).catch((err) => {
    throw new ApiError(502, "Couldn't load the attached files. Remove them and add them again.", {}, err)
  })
  let mime: string
  try {
    mime = buildEmailBlastMime(
      variables,
      blast.subject,
      blast.body_html,
      blast.body_text,
      blast.sender_name,
      blast.sender_email,
      { name: user.name || user.username, email: user.email },
      files,
    )
  } catch (err) {
    throw badRequest(`Could not build the test email: ${err instanceof Error ? err.message : String(err)}`)
  }
  try {
    await sendGmail(token.accessToken, mime, files.length > 0)
  } catch (err) {
    throw new ApiError(502, 'Gmail did not accept the test email.', {}, err)
  }
  return c.json({ sent_to: user.email })
})

emailBlasts.post('/api/email/send', requireAuth, async (c) => {
  const user = currentUser(c)
  const message = 'Invalid send request.'
  const input = fields(await bindJSON(c, message), message)
  const campaignId = input.string('campaign_id').trim()
  const dryRun = input.bool('dry_run') ?? false
  const rerun = input.bool('rerun') ?? false

  const result = await transaction(async (tx) => {
    const blast = await findBlast(tx, campaignId, user.id, true)
    if (!blast) throw notFound(NOT_FOUND)
    const [{ n: recipients, failed }] = await tx<{ n: number; failed: number }[]>`
      select count(*)::int as n, (count(*) filter (where failed))::int as failed
      from public.email_blast_leads where campaign = ${blast.id}
    `
    const problem = emailBlastSendValidation(blast.status, dryRun, rerun, recipients, failed)
    if (problem) throw badRequest(problem)
    if (dryRun) {
      await tx`update public.email_blasts set status = 'draft' where id = ${blast.id}`
      await tx`delete from public.email_blast_jobs where blast = ${blast.id}`
      return { recipients, failed }
    }
    if (rerun) {
      await tx`
        update public.email_blast_leads set failed = false, error_message = '', sent_at = '', failed_at = null
        where campaign = ${blast.id} and failed
      `
    }
    const totals = rerun ? tx`total_failed = t.failed` : tx`total_sent = t.sent, total_failed = t.failed`
    await tx`
      update public.email_blasts b
      set status = 'sending', error_message = '', ${totals}
      from (
        select count(*) filter (where sent) as sent, count(*) filter (where failed) as failed
        from public.email_blast_leads where campaign = ${blast.id}
      ) t
      where b.id = ${blast.id}
    `
    await tx`
      insert into public.email_blast_jobs (blast, last_seq)
      select ${blast.id}, coalesce(max(seq), 0) from public.email_blast_leads where campaign = ${blast.id}
      on conflict (blast) do update set next_index = 0, run_sent = 0, run_failed = 0, next_batch_at = now(),
        lease_token = null, lease_until = null, last_seq = excluded.last_seq
    `
    return { recipients, failed }
  })

  if (dryRun) {
    console.log(`[DRY RUN] Campaign ${campaignId}: would send to ${result.recipients} recipients`)
    return c.json({ message: 'Dry run complete', dry_run: true, total_recipients: result.recipients })
  }
  runInBackground(`email blast ${campaignId}`, () => runDueEmailBlasts(campaignId))
  if (rerun) {
    return c.json({ message: 'Retrying failed recipients', dry_run: false, total_recipients: result.recipients, retrying: result.failed })
  }
  return c.json({ message: 'Campaign started', dry_run: false, total_recipients: result.recipients })
})

emailBlasts.post('/api/internal/cron/email-blasts', requireCronSecret, (c) => {
  runInBackground('email blast cron', () => runDueEmailBlasts())
  return c.json({ ok: true }, 202)
})

emailBlasts.post('/api/internal/cron/attachments-cleanup', requireCronSecret, (c) => {
  runInBackground('attachments cleanup', async () => {
    const removed = await removeUnusedAttachments(sql)
    if (removed > 0) console.log(`attachments cleanup removed ${removed} unused files`)
  })
  return c.json({ ok: true }, 202)
})
