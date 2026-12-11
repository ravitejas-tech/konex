import { type Db, sql, transaction } from '../db.ts'
import { buildEmailBlastMime, type MailAttachment, sendGmail } from '../gmail.ts'
import { downloadAttachments } from './attachment-storage.ts'
import { storedAttachments } from './attachments.ts'
import { BATCH_SIZE_DEFAULT, batchEnd, type ContactVariables, recipientVariables } from './blasts.ts'
import { senderAccessToken, SenderTokenError } from './sender-token.ts'

const WORK_BUDGET_MS = 100_000
const CLAIM_RESERVE_MS = 20_000
const LEASE = '10 minutes'
const RECIPIENT_PAUSE_MS = 300
const RETRY_DELAY_MS = 60_000

class BlastFailure extends Error {}
class LeaseLost extends Error {}

interface Job {
  blast: string
  next_index: number
  run_sent: number
  run_failed: number
  last_seq: string
  lease_token: string
}

interface Blast {
  id: string
  status: string
  subject: string
  body_html: string
  body_text: string
  sender_name: string
  sender_email: string
  sender_account: string | null
  batch_size: number
  delay_between_batches: number
  attachments: unknown
}

interface Recipient {
  id: string
  name: string
  email: string
  sent: boolean
  failed: boolean
  lead: string | null
}

interface Progress {
  index: number
  sent: number
  failed: number
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
const messageOf = (err: unknown) => (err instanceof Error ? err.message : String(err))

export async function contactVariables(db: Db, recipient: { name: string; email: string; lead: string | null }) {
  const columns = db`"name", email, phone, company`
  let lead: ContactVariables | undefined
  if (recipient.lead) [lead] = await db<ContactVariables[]>`select ${columns} from public.leads where id = ${recipient.lead}`
  if (!lead) [lead] = await db<ContactVariables[]>`select ${columns} from public.leads where lower(email) = lower(${recipient.email}) limit 1`
  return recipientVariables(recipient, lead ?? null)
}

export async function runDueEmailBlasts(onlyBlast?: string): Promise<void> {
  const deadline = Date.now() + WORK_BUDGET_MS
  await sql`
    delete from public.email_blast_jobs j
    using public.email_blasts b
    where b.id = j.blast and b.status not in ('sending', 'paused')
  `
  while (Date.now() < deadline - CLAIM_RESERVE_MS) {
    const job = await claimJob(onlyBlast)
    if (!job) return
    await runJob(job, deadline)
  }
}

async function claimJob(onlyBlast?: string): Promise<Job | null> {
  const token = crypto.randomUUID()
  const only = onlyBlast ? sql`and j2.blast = ${onlyBlast}` : sql``
  const [job] = await sql<Job[]>`
    update public.email_blast_jobs j
    set lease_token = ${token}, lease_until = now() + ${LEASE}::interval
    where j.blast = (
      select j2.blast
      from public.email_blast_jobs j2
      join public.email_blasts b on b.id = j2.blast
      where b.status = 'sending'
        and j2.next_batch_at <= now()
        and (j2.lease_until is null or j2.lease_until < now())
        ${only}
      order by j2.next_batch_at
      limit 1
      for update of j2 skip locked
    )
    returning j.blast, j.next_index, j.run_sent, j.run_failed, j.last_seq, j.lease_token
  `
  return job ?? null
}

async function runJob(job: Job, deadline: number): Promise<void> {
  try {
    await sendJob(job, deadline)
  } catch (err) {
    if (err instanceof LeaseLost) return
    if (err instanceof BlastFailure) {
      console.error(`email blast ${job.blast} failed: ${err.message}`)
      await failBlast(job, err.message)
      return
    }
    console.error(`email blast ${job.blast} run interrupted`, err)
    await releaseJob(job, null, new Date(Date.now() + RETRY_DELAY_MS))
      .catch((releaseErr) => console.error('could not release email blast job', releaseErr))
  }
}

async function sendJob(job: Job, deadline: number): Promise<void> {
  const [blast] = await sql<Blast[]>`
    select id, status, subject, body_html, body_text, sender_name, sender_email, sender_account, batch_size, delay_between_batches,
      attachments
    from public.email_blasts where id = ${job.blast}
  `
  if (blast?.status === 'paused') {
    await releaseJob(job, null)
    return
  }
  if (!blast || blast.status !== 'sending') {
    await sql`delete from public.email_blast_jobs where blast = ${job.blast} and lease_token = ${job.lease_token}`
    return
  }
  const accessToken = await blastAccessToken(blast)
  const files = await downloadAttachments(storedAttachments(blast.attachments)).catch((err) => {
    throw new BlastFailure(messageOf(err))
  })
  const batchSize = Math.trunc(blast.batch_size) > 0 ? Math.trunc(blast.batch_size) : BATCH_SIZE_DEFAULT
  const delaySeconds = Math.trunc(blast.delay_between_batches)
  const [{ total }] = await sql<{ total: number }[]>`
    select count(*)::int as total from public.email_blast_leads
    where campaign = ${blast.id} and seq <= ${job.last_seq}
  `
  const progress: Progress = { index: job.next_index, sent: job.run_sent, failed: job.run_failed }

  while (progress.index < total) {
    const end = batchEnd(progress.index, batchSize, total)
    const recipients = await sql<Recipient[]>`
      select id, "name", email, sent, failed, lead from public.email_blast_leads
      where campaign = ${blast.id} and seq <= ${job.last_seq}
      order by seq
      offset ${progress.index} limit ${end - progress.index}
    `
    if (recipients.length === 0) break
    for (const recipient of recipients) {
      if (Date.now() >= deadline) {
        await releaseJob(job, progress, new Date())
        return
      }
      if (recipient.sent || recipient.failed) {
        progress.index++
        await saveProgress(job, progress)
        continue
      }
      if (!(await stillSending(job))) {
        await releaseJob(job, progress)
        return
      }
      await deliver(blast, accessToken, files, recipient, job, progress)
    }
    if (progress.index < end) continue
    await saveTotals(job)
    if (progress.index < total && delaySeconds > 0) {
      const dueAt = Date.now() + delaySeconds * 1000
      if (dueAt >= deadline) {
        await releaseJob(job, progress, new Date(dueAt))
        return
      }
      await sleep(delaySeconds * 1000)
    }
  }
  await completeBlast(job)
}

async function blastAccessToken(blast: Blast): Promise<string> {
  if (!blast.sender_account) throw new BlastFailure('campaign has no sender account')
  try {
    return (await senderAccessToken(blast.sender_account)).accessToken
  } catch (err) {
    if (err instanceof SenderTokenError) throw new BlastFailure(err.message)
    throw err
  }
}

async function stillSending(job: Job): Promise<boolean> {
  const [row] = await sql<{ status: string }[]>`
    select b.status
    from public.email_blast_jobs j
    join public.email_blasts b on b.id = j.blast
    where j.blast = ${job.blast} and j.lease_token = ${job.lease_token}
  `
  if (!row) throw new LeaseLost()
  return row.status === 'sending'
}

async function deliver(
  blast: Blast,
  accessToken: string,
  files: MailAttachment[],
  recipient: Recipient,
  job: Job,
  progress: Progress,
): Promise<void> {
  const variables = await contactVariables(sql, recipient)
  let ok = true
  let error = ''
  try {
    const mime = buildEmailBlastMime(
      variables,
      blast.subject,
      blast.body_html,
      blast.body_text,
      blast.sender_name,
      blast.sender_email,
      undefined,
      files,
    )
    await sendGmail(accessToken, mime, files.length > 0)
  } catch (err) {
    ok = false
    error = messageOf(err)
  }
  progress.index++
  if (ok) progress.sent++
  else progress.failed++

  const now = new Date()
  const result = ok
    ? { sent: true, failed: false, error_message: '', sent_at: now.toISOString(), failed_at: null }
    : { sent: false, failed: true, error_message: error, failed_at: now }
  let leased: boolean
  try {
    leased = await transaction(async (tx) => {
      await tx`update public.email_blast_leads set ${tx(result)} where id = ${recipient.id}`
      const rows = await tx`
        update public.email_blast_jobs
        set next_index = ${progress.index}, run_sent = ${progress.sent}, run_failed = ${progress.failed}
        where blast = ${job.blast} and lease_token = ${job.lease_token}
        returning blast
      `
      if (rows.length === 0) return false
      await tx`
        update public.email_blasts
        set total_sent = total_sent + ${ok ? 1 : 0}, total_failed = total_failed + ${ok ? 0 : 1}
        where id = ${job.blast}
      `
      return true
    })
  } catch (err) {
    throw new BlastFailure(`could not save recipient result: ${messageOf(err)}`)
  }
  if (!leased) throw new LeaseLost()
  await sleep(RECIPIENT_PAUSE_MS)
}

async function saveProgress(job: Job, progress: Progress): Promise<void> {
  const rows = await sql`
    update public.email_blast_jobs
    set next_index = ${progress.index}, run_sent = ${progress.sent}, run_failed = ${progress.failed}
    where blast = ${job.blast} and lease_token = ${job.lease_token}
    returning blast
  `
  if (rows.length === 0) throw new LeaseLost()
}

const recipientTotals = (db: Db, blast: string) => db`
  select count(*) filter (where sent) as sent, count(*) filter (where failed) as failed
  from public.email_blast_leads where campaign = ${blast}
`

async function saveTotals(job: Job): Promise<void> {
  const rows = await sql`
    update public.email_blasts b
    set total_sent = t.sent, total_failed = t.failed
    from (${recipientTotals(sql, job.blast)}) t, public.email_blast_jobs j
    where b.id = ${job.blast} and j.blast = b.id and j.lease_token = ${job.lease_token}
    returning b.id
  `.catch((err) => {
    throw new BlastFailure(`could not save campaign progress: ${messageOf(err)}`)
  })
  if (rows.length === 0) throw new LeaseLost()
}

async function completeBlast(job: Job): Promise<void> {
  let leased: boolean
  try {
    leased = await transaction(async (tx) => {
      const rows = await tx`
        delete from public.email_blast_jobs where blast = ${job.blast} and lease_token = ${job.lease_token} returning blast
      `
      if (rows.length === 0) return false
      await tx`
        update public.email_blasts b
        set status = 'completed', sent_at = ${new Date().toISOString()}, error_message = '',
            total_sent = t.sent, total_failed = t.failed
        from (${recipientTotals(tx, job.blast)}) t
        where b.id = ${job.blast}
      `
      return true
    })
  } catch (err) {
    throw new BlastFailure(`could not mark campaign completed: ${messageOf(err)}`)
  }
  if (!leased) throw new LeaseLost()
}

async function failBlast(job: Job, message: string): Promise<void> {
  try {
    await transaction(async (tx) => {
      const rows = await tx`
        delete from public.email_blast_jobs where blast = ${job.blast} and lease_token = ${job.lease_token} returning blast
      `
      if (rows.length > 0) {
        await tx`
          update public.email_blasts b
          set status = 'failed', error_message = ${message}, total_sent = t.sent, total_failed = t.failed
          from (${recipientTotals(tx, job.blast)}) t
          where b.id = ${job.blast}
        `
      }
    })
  } catch (err) {
    console.error(`could not mark email blast ${job.blast} failed`, err)
  }
}

async function releaseJob(job: Job, progress: Progress | null, nextBatchAt?: Date): Promise<void> {
  const cursor = progress
    ? sql`, next_index = ${progress.index}, run_sent = ${progress.sent}, run_failed = ${progress.failed}`
    : sql``
  await sql`
    update public.email_blast_jobs
    set lease_token = null, lease_until = null, next_batch_at = coalesce(${nextBatchAt ?? null}::timestamptz, next_batch_at) ${cursor}
    where blast = ${job.blast} and lease_token = ${job.lease_token}
  `
}
