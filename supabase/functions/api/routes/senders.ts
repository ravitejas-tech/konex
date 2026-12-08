import { Hono } from 'hono'
import { type AppEnv, assertModule, currentUser, requireAuth } from '../../_shared/auth.ts'
import { type Db, isUUID, sql } from '../../_shared/db.ts'
import { env, frontendURL } from '../../_shared/env.ts'
import { badRequest, internal, notFound } from '../../_shared/http.ts'
import { bindJSON, fields } from '../../_shared/email/bind.ts'
import { trimSpace } from '../../_shared/email/csv.ts'
import {
  exchangeGmailCode,
  getGmailProfileEmail,
  GMAIL_OAUTH_STATE_TTL_MS,
  gmailAuthURL,
  gmailRedirectURI,
  randomOAuthStateID,
  testGmailRefreshToken,
} from '../../_shared/email/oauth.ts'
import { senderPublicOutput, type SenderRow } from '../../_shared/email/senders.ts'

interface OAuthStateRow {
  username: string
  name: string
  is_default: boolean
  sender_id: string
  expires_at: string
}

const NOT_FOUND = 'Sender account not found.'
const PUBLIC_COLUMNS = sql`id, "name", email, is_default, created`

async function findSender(id: string): Promise<SenderRow | null> {
  if (!isUUID(id)) return null
  const [row] = await sql<SenderRow[]>`select ${PUBLIC_COLUMNS} from public.sender_accounts where id = ${id}`
  return row ?? null
}

async function clearOtherDefaultSenders(db: Db, exceptId: string | null): Promise<void> {
  await db`update public.sender_accounts set is_default = false where is_default and id is distinct from ${exceptId}::uuid`
}

export const senders = new Hono<AppEnv>({ strict: false })

senders.get('/api/senders', requireAuth, async (c) => {
  assertModule(currentUser(c), 'senders')
  try {
    const rows = await sql<SenderRow[]>`select ${PUBLIC_COLUMNS} from public.sender_accounts order by created`
    return c.json(rows.map(senderPublicOutput))
  } catch (err) {
    throw internal('Failed to load sender accounts.', err)
  }
})

senders.patch('/api/senders/:id', requireAuth, async (c) => {
  assertModule(currentUser(c), 'senders')
  const sender = await findSender(c.req.param('id'))
  if (!sender) throw notFound(NOT_FOUND)
  const message = 'Invalid sender update.'
  const input = fields(await bindJSON(c, message), message)
  const nameInput = input.optionalString('name')
  const isDefault = input.bool('is_default')
  const name = nameInput === null ? sender.name : trimSpace(nameInput)
  if (nameInput !== null && name === '') throw badRequest('Sender display name is required.')
  try {
    const updated = await sql.begin(async (tx) => {
      if (isDefault === true) await clearOtherDefaultSenders(tx, sender.id)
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
  assertModule(currentUser(c), 'senders')
  const sender = await findSender(c.req.param('id'))
  if (!sender) throw notFound(NOT_FOUND)
  try {
    await sql`delete from public.sender_accounts where id = ${sender.id}`
  } catch (err) {
    throw internal('Could not delete sender account.', err)
  }
  return c.body(null, 204)
})

senders.get('/api/senders/gmail/connect', requireAuth, async (c) => {
  const user = assertModule(currentUser(c), 'senders')
  const clientId = env('GMAIL_CLIENT_ID')
  if (clientId === '' || env('GMAIL_CLIENT_SECRET') === '') {
    throw badRequest('Gmail OAuth is not configured. Set GMAIL_CLIENT_ID and GMAIL_CLIENT_SECRET.')
  }
  const name = trimSpace(c.req.query('name') ?? '')
  if (name === '') throw badRequest('Sender display name is required.')

  const state = randomOAuthStateID()
  try {
    await sql`
      insert into public.gmail_oauth_states ${sql({
        state_key: state,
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
  const redirect = (result: string) => c.redirect(`${frontendURL()}/senders?${result}`, 302)
  if ((c.req.query('error') ?? '') !== '') return redirect('error=oauth_denied')
  const code = c.req.query('code') ?? ''
  const stateKey = c.req.query('state') ?? ''
  if (code === '' || stateKey === '') return redirect('error=missing_params')

  let state: OAuthStateRow | undefined
  try {
    ;[state] = await sql<OAuthStateRow[]>`
      delete from public.gmail_oauth_states where state_key = ${stateKey}
      returning username, "name", is_default, sender_id, expires_at
    `
  } catch (err) {
    throw internal('Could not consume Gmail OAuth state.', err)
  }
  if (!state) return redirect('error=invalid_state')
  const expiresAt = Date.parse(state.expires_at)
  if (Number.isNaN(expiresAt) || Date.now() > expiresAt) return redirect('error=invalid_state')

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
    email = await getGmailProfileEmail(accessToken)
  } catch {
    return redirect('error=profile_failed')
  }
  if (email === '') return redirect('error=profile_failed')

  let existing: { id: string; gmail_refresh_token: string } | undefined
  if (state.sender_id !== '') {
    if (isUUID(state.sender_id)) {
      try {
        ;[existing] = await sql<{ id: string; gmail_refresh_token: string }[]>`
          select id, gmail_refresh_token from public.sender_accounts where id = ${state.sender_id}
        `
      } catch {
        existing = undefined
      }
    }
    if (!existing) return redirect('error=sender_not_found')
  } else {
    try {
      ;[existing] = await sql<{ id: string; gmail_refresh_token: string }[]>`
        select id, gmail_refresh_token from public.sender_accounts where email = ${email}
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
  }
  try {
    await sql.begin(async (tx) => {
      if (values.is_default) await clearOtherDefaultSenders(tx, existing?.id ?? null)
      if (existing) await tx`update public.sender_accounts set ${tx(values)} where id = ${existing.id}`
      else await tx`insert into public.sender_accounts ${tx(values)}`
    })
  } catch (err) {
    throw internal('Could not save connected Gmail account.', err)
  }
  return redirect('connected=true')
})

senders.post('/api/senders/:id/test', requireAuth, async (c) => {
  assertModule(currentUser(c), 'senders')
  const id = c.req.param('id')
  const [sender] = isUUID(id)
    ? await sql<{ gmail_client_id: string; gmail_client_secret: string; gmail_refresh_token: string }[]>`
        select gmail_client_id, gmail_client_secret, gmail_refresh_token from public.sender_accounts where id = ${id}
      `
    : []
  if (!sender) throw notFound(NOT_FOUND)
  const clientId = env('GMAIL_CLIENT_ID') || sender.gmail_client_id
  const clientSecret = env('GMAIL_CLIENT_SECRET') || sender.gmail_client_secret
  if (clientId === '' || clientSecret === '' || sender.gmail_refresh_token === '') {
    throw badRequest('Sender account is missing Gmail OAuth credentials.')
  }
  let status: number
  try {
    status = await testGmailRefreshToken(clientId, clientSecret, sender.gmail_refresh_token)
  } catch (err) {
    throw internal('Gmail token exchange request failed.', err)
  }
  if (status !== 200) {
    throw badRequest('Gmail token exchange failed; reconnect this account or check the OAuth configuration.')
  }
  return c.json({ ok: true, message: 'Credentials are valid — token exchange succeeded' })
})
