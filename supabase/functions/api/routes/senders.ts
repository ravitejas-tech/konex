import { Hono } from 'hono'
import { type AppEnv, currentUser, requireAuth } from '../../_shared/auth.ts'
import { type Db, isUUID, sql, transaction } from '../../_shared/db.ts'
import { env, frontendURL } from '../../_shared/env.ts'
import { buildEmailBlastMessage, sendGmailMessage } from '../../_shared/gmail.ts'
import { ApiError, badRequest, internal, notFound } from '../../_shared/http.ts'
import { bindJSON, fields } from '../../_shared/email/bind.ts'
import {
  exchangeGmailCode,
  getGoogleAccountEmail,
  GMAIL_OAUTH_STATE_TTL_MS,
  gmailAuthURL,
  gmailRedirectURI,
  randomOAuthStateID,
  revokeGoogleToken,
} from '../../_shared/email/oauth.ts'
import { senderAccessToken, senderTokenApiError } from '../../_shared/email/sender-token.ts'
import { senderPublicOutput, type SenderRow } from '../../_shared/email/senders.ts'

interface OAuthStateRow {
  owner: string
  username: string
  name: string
  is_default: boolean
  sender_id: string
  expires_at: string
}

const NOT_FOUND = 'Sender account not found.'
const PUBLIC_COLUMNS = sql`id, "name", email, is_default, needs_reconnect, created`
const TEST_SUBJECT = 'Konex test email'
const TEST_BODY = '<p>This is a test email from {sender_name} &lt;{sender_email}&gt;, sent by Konex.</p>'

async function findSender(id: string, owner: string): Promise<SenderRow | null> {
  if (!isUUID(id)) return null
  const [row] = await sql<SenderRow[]>`select ${PUBLIC_COLUMNS} from public.sender_accounts where id = ${id} and owner = ${owner}`
  return row ?? null
}

async function clearOtherDefaultSenders(db: Db, owner: string, exceptId: string | null): Promise<void> {
  await db`
    update public.sender_accounts set is_default = false
    where owner = ${owner} and is_default and id is distinct from ${exceptId}::uuid
  `
}

export const senders = new Hono<AppEnv>({ strict: false })

senders.get('/api/senders', requireAuth, async (c) => {
  const user = currentUser(c)
  try {
    const rows = await sql<SenderRow[]>`
      select ${PUBLIC_COLUMNS} from public.sender_accounts where owner = ${user.id} order by created
    `
    return c.json(rows.map(senderPublicOutput))
  } catch (err) {
    throw internal('Failed to load sender accounts.', err)
  }
})

senders.patch('/api/senders/:id', requireAuth, async (c) => {
  const user = currentUser(c)
  const sender = await findSender(c.req.param('id'), user.id)
  if (!sender) throw notFound(NOT_FOUND)
  const message = 'Invalid sender update.'
  const input = fields(await bindJSON(c, message), message)
  const nameInput = input.optionalString('name')
  const isDefault = input.bool('is_default')
  const name = nameInput === null ? sender.name : nameInput.trim()
  if (nameInput !== null && name === '') throw badRequest('Sender display name is required.')
  try {
    const updated = await transaction(async (tx) => {
      if (isDefault === true) await clearOtherDefaultSenders(tx, user.id, sender.id)
      const [row] = await tx<SenderRow[]>`
        update public.sender_accounts set "name" = ${name}, is_default = ${isDefault ?? sender.is_default}
        where id = ${sender.id}
        returning ${PUBLIC_COLUMNS}
      `
      if (nameInput !== null) {
        await tx`
          update public.email_blasts set sender_name = ${name}
          where sender_account = ${sender.id} and status not in ('completed', 'failed')
        `
      }
      return row
    })
    return c.json(senderPublicOutput(updated))
  } catch (err) {
    throw internal('Could not update sender account.', err)
  }
})

senders.delete('/api/senders/:id', requireAuth, async (c) => {
  const sender = await findSender(c.req.param('id'), currentUser(c).id)
  if (!sender) throw notFound(NOT_FOUND)
  let removed: { gmail_refresh_token: string; shared: boolean } | undefined
  try {
    ;[removed] = await sql<{ gmail_refresh_token: string; shared: boolean }[]>`
      delete from public.sender_accounts s where s.id = ${sender.id}
      returning s.gmail_refresh_token,
        exists (select 1 from public.sender_accounts o where lower(o.email) = lower(s.email) and o.id <> s.id) as shared
    `
  } catch (err) {
    throw internal('Could not delete sender account.', err)
  }
  if (removed?.gmail_refresh_token && !removed.shared) {
    await revokeGoogleToken(removed.gmail_refresh_token).catch((err) =>
      console.error('could not revoke Google access for a removed sender account', err instanceof Error ? err.message : err)
    )
  }
  return c.body(null, 204)
})

senders.get('/api/senders/gmail/connect', requireAuth, async (c) => {
  const user = currentUser(c)
  const clientId = env('GMAIL_CLIENT_ID')
  if (clientId === '' || env('GMAIL_CLIENT_SECRET') === '') {
    throw badRequest('Gmail OAuth is not configured. Set GMAIL_CLIENT_ID and GMAIL_CLIENT_SECRET.')
  }
  const name = (c.req.query('name') ?? '').trim()
  if (name === '') throw badRequest('Sender display name is required.')

  const state = randomOAuthStateID()
  try {
    await sql`
      insert into public.gmail_oauth_states ${sql({
        state_key: state,
        owner: user.id,
        username: user.username,
        name,
        is_default: c.req.query('is_default') === 'true',
        sender_id: c.req.query('sender_id') ?? '',
        expires_at: new Date(Date.now() + GMAIL_OAUTH_STATE_TTL_MS).toISOString(),
      })}
    `
  } catch (err) {
    throw internal('Could not persist Gmail OAuth state.', err)
  }
  return c.json({ url: gmailAuthURL(clientId, gmailRedirectURI(), state) })
})

senders.get('/api/senders/gmail/callback', async (c) => {
  const redirect = (result: string) => c.redirect(`${frontendURL()}/settings/accounts?${result}`, 302)
  if ((c.req.query('error') ?? '') !== '') return redirect('error=oauth_denied')
  const code = c.req.query('code') ?? ''
  const stateKey = c.req.query('state') ?? ''
  if (code === '' || stateKey === '') return redirect('error=missing_params')

  let state: OAuthStateRow | undefined
  try {
    ;[state] = await sql<OAuthStateRow[]>`
      delete from public.gmail_oauth_states where state_key = ${stateKey}
      returning owner, username, "name", is_default, sender_id, expires_at
    `
  } catch (err) {
    throw internal('Could not consume Gmail OAuth state.', err)
  }
  if (!state) return redirect('error=invalid_state')
  const expiresAt = Date.parse(state.expires_at)
  if (Number.isNaN(expiresAt) || Date.now() > expiresAt) return redirect('error=invalid_state')
  const owner = state.owner

  let accessToken: string
  let refreshToken: string
  try {
    const token = await exchangeGmailCode(code)
    accessToken = token.access_token
    refreshToken = token.refresh_token
  } catch {
    return redirect('error=token_exchange_failed')
  }
  let email: string
  try {
    email = await getGoogleAccountEmail(accessToken)
  } catch {
    return redirect('error=profile_failed')
  }
  if (email === '') return redirect('error=profile_failed')

  let existing: { id: string; gmail_refresh_token: string } | undefined
  if (state.sender_id !== '') {
    if (isUUID(state.sender_id)) {
      try {
        ;[existing] = await sql<{ id: string; gmail_refresh_token: string }[]>`
          select id, gmail_refresh_token from public.sender_accounts where id = ${state.sender_id} and owner = ${owner}
        `
      } catch {
        existing = undefined
      }
    }
    if (!existing) return redirect('error=sender_not_found')
  } else {
    try {
      ;[existing] = await sql<{ id: string; gmail_refresh_token: string }[]>`
        select id, gmail_refresh_token from public.sender_accounts where owner = ${owner} and email = ${email}
      `
    } catch (err) {
      throw internal('Could not check for an existing sender account.', err)
    }
  }
  if (refreshToken === '') refreshToken = existing?.gmail_refresh_token ?? ''
  if (refreshToken === '') return redirect('error=no_refresh_token')

  const values = {
    name: state.name,
    email,
    gmail_client_id: env('GMAIL_CLIENT_ID'),
    gmail_client_secret: env('GMAIL_CLIENT_SECRET'),
    gmail_refresh_token: refreshToken,
    is_default: state.is_default,
    needs_reconnect: false,
  }
  try {
    await transaction(async (tx) => {
      if (values.is_default) await clearOtherDefaultSenders(tx, owner, existing?.id ?? null)
      if (existing) await tx`update public.sender_accounts set ${tx(values)} where id = ${existing.id}`
      else await tx`insert into public.sender_accounts ${tx({ ...values, owner })}`
    })
  } catch (err) {
    throw internal('Could not save connected Gmail account.', err)
  }
  return redirect('connected=true')
})

senders.post('/api/senders/:id/test', requireAuth, async (c) => {
  const user = currentUser(c)
  const sender = await findSender(c.req.param('id'), user.id)
  if (!sender) throw notFound(NOT_FOUND)
  const token = await senderAccessToken(sender.id).catch((err) => {
    throw senderTokenApiError(err)
  })
  let raw: string
  try {
    raw = buildEmailBlastMessage(
      { name: user.name || user.username, email: user.email },
      TEST_SUBJECT,
      TEST_BODY,
      '',
      token.sender.name,
      token.sender.email,
    )
  } catch (err) {
    throw badRequest(`Could not build the test email: ${err instanceof Error ? err.message : String(err)}`)
  }
  try {
    await sendGmailMessage(token.accessToken, raw)
  } catch (err) {
    throw new ApiError(502, 'Gmail did not accept the test email.', {}, err)
  }
  return c.json({ ok: true, sent_to: user.email, message: `Test email sent to ${user.email}.` })
})
