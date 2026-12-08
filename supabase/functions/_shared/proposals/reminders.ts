import { sql } from '../db.ts'
import { env } from '../env.ts'
import { buildEmailBlastMessage, refreshGmailAccessToken, sendGmailMessage } from '../gmail.ts'
import { parseLegacyDateTime } from './dates.ts'
import type { ProposalRow } from './records.ts'
import { escapeHTML, isClosedProposalStatus, reminderMessage } from './text.ts'

const REMINDER_TITLE = 'Follow-up reminder'

function reminderDue(raw: string, id: string, now: Date): boolean {
  let reminder: Date | null
  try {
    reminder = parseLegacyDateTime(raw)
  } catch (err) {
    throw new Error(`parse reminder date for proposal ${JSON.stringify(id)}: ${(err as Error).message}`)
  }
  return reminder !== null && reminder.getTime() <= now.getTime()
}

function deadlinePassed(raw: string, id: string, now: Date): boolean {
  let deadline: Date | null
  try {
    deadline = parseLegacyDateTime(raw)
  } catch (err) {
    throw new Error(`parse deadline for proposal ${JSON.stringify(id)}: ${(err as Error).message}`)
  }
  return deadline !== null && deadline.getTime() < now.getTime()
}

export async function processProposalReminders(now: Date): Promise<void> {
  const proposals = await sql<ProposalRow[]>`
    select * from public.proposals where not reminder_sent and reminder_date <> '' order by created
  `
  for (const proposal of proposals) {
    if (isClosedProposalStatus(proposal.status) || !reminderDue(proposal.reminder_date, proposal.id, now)) continue
    const username = proposal.assigned_accounts_user.trim() || proposal.created_by.trim()
    if (username === '') {
      throw new Error(`proposal ${JSON.stringify(proposal.id)} is due for a reminder but has no assigned or creator user`)
    }
    const message = reminderMessage(proposal)
    const link = `/proposals/${proposal.id}`
    const shouldSendEmail = await sql.begin(async (tx) => {
      const [current] = await tx<ProposalRow[]>`select * from public.proposals where id = ${proposal.id} for update`
      if (!current) throw new Error(`reload due proposal ${JSON.stringify(proposal.id)}: not found`)
      if (current.reminder_sent || isClosedProposalStatus(current.status) || !reminderDue(current.reminder_date, current.id, now)) {
        return false
      }
      const existing = await tx`
        select 1 from public.notifications where "user" = ${username} and link = ${link} and title = ${REMINDER_TITLE} limit 1
      `
      let notified = false
      if (existing.length === 0) {
        await tx`
          insert into public.notifications ${tx({ user: username, title: REMINDER_TITLE, message, link, is_read: false })}
        `
        notified = true
      }
      await tx`update public.proposals set reminder_sent = true where id = ${current.id}`
      await tx`
        insert into public.proposal_activities ${tx({
          proposal: current.id, type: 'reminder_fired', actor: 'system',
          description: 'Follow-up reminder sent (in-app notification)',
        })}
      `
      return notified
    })
    if (shouldSendEmail) {
      await sendReminderEmail(username, message).catch((err) => {
        console.error(`best-effort reminder email failed for proposal ${JSON.stringify(proposal.id)}: ${(err as Error).message}`)
      })
    }
  }
}

export async function expireOverdueProposals(now: Date): Promise<void> {
  const proposals = await sql<ProposalRow[]>`select * from public.proposals where deadline <> '' order by created`
  for (const proposal of proposals) {
    if (isClosedProposalStatus(proposal.status) || !deadlinePassed(proposal.deadline, proposal.id, now)) continue
    await sql.begin(async (tx) => {
      const [current] = await tx<ProposalRow[]>`select * from public.proposals where id = ${proposal.id} for update`
      if (!current) throw new Error(`reload overdue proposal ${JSON.stringify(proposal.id)}: not found`)
      if (isClosedProposalStatus(current.status) || !deadlinePassed(current.deadline, current.id, now)) return
      await tx`update public.proposals set status = 'expired' where id = ${current.id}`
      await tx`
        insert into public.proposal_activities ${tx({
          proposal: current.id, type: 'status_change', actor: 'system', old_value: current.status, new_value: 'expired',
          description: 'Response deadline passed — extend the deadline to re-open',
        })}
      `
    })
  }
}

interface ReminderSender {
  name: string
  email: string
  gmail_client_id: string
  gmail_client_secret: string
  gmail_refresh_token: string
}

async function sendReminderEmail(username: string, message: string): Promise<void> {
  const [user] = await sql<{ name: string; email: string }[]>`
    select name, email from public.users where username = ${username}
  `
  const recipient = user?.email.trim() ?? ''
  if (!user || recipient === '') return
  let senders = await sql<ReminderSender[]>`select * from public.sender_accounts where is_default limit 1`
  if (senders.length === 0) senders = await sql<ReminderSender[]>`select * from public.sender_accounts order by created limit 1`
  const sender = senders[0]
  if (!sender) return
  const clientId = env('GMAIL_CLIENT_ID') || sender.gmail_client_id.trim()
  const clientSecret = env('GMAIL_CLIENT_SECRET') || sender.gmail_client_secret.trim()
  const refreshToken = sender.gmail_refresh_token.trim()
  if (!clientId || !clientSecret || !refreshToken) return
  const accessToken = await refreshGmailAccessToken(clientId, clientSecret, refreshToken)
  let raw: string
  try {
    raw = buildEmailBlastMessage(
      { email: recipient, name: user.name },
      REMINDER_TITLE,
      `<p>${escapeHTML(message)}</p>`,
      message,
      sender.name,
      sender.email,
    )
  } catch (err) {
    throw new Error(`build follow-up reminder email: ${(err as Error).message}`)
  }
  try {
    await sendGmailMessage(accessToken, raw)
  } catch (err) {
    throw new Error(`send follow-up reminder email: ${(err as Error).message}`)
  }
}

export async function runReminderCycle(): Promise<void> {
  try {
    await processProposalReminders(new Date())
  } catch (err) {
    console.error(`proposal reminder scan failed: ${(err as Error).message}`)
  }
  try {
    await expireOverdueProposals(new Date())
  } catch (err) {
    console.error(`proposal expiry scan failed: ${(err as Error).message}`)
  }
}
