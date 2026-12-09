import { isUUID, sql } from '../db.ts'
import { env } from '../env.ts'
import { GmailTokenError, refreshGmailAccessToken } from '../gmail.ts'
import { ApiError, badRequest, notFound } from '../http.ts'

export type SenderTokenProblem = 'not_found' | 'not_configured' | 'reconnect' | 'unavailable'

export class SenderTokenError extends Error {
  constructor(public problem: SenderTokenProblem, message: string, public override cause?: unknown) {
    super(message)
  }
}

export interface SenderToken {
  sender: { id: string; name: string; email: string }
  accessToken: string
}

interface SenderSecrets {
  id: string
  name: string
  email: string
  needs_reconnect: boolean
  gmail_client_id: string
  gmail_client_secret: string
  gmail_refresh_token: string
}

const messageOf = (err: unknown) => (err instanceof Error ? err.message : String(err))

async function setNeedsReconnect(id: string, value: boolean): Promise<void> {
  try {
    await sql`update public.sender_accounts set needs_reconnect = ${value} where id = ${id} and needs_reconnect <> ${value}`
  } catch (err) {
    console.error(`could not update needs_reconnect for sender ${id}`, err)
  }
}

export async function senderAccessToken(senderId: string): Promise<SenderToken> {
  const [sender] = isUUID(senderId)
    ? await sql<SenderSecrets[]>`
        select id, "name", email, needs_reconnect, gmail_client_id, gmail_client_secret, gmail_refresh_token
        from public.sender_accounts where id = ${senderId}
      `
    : []
  if (!sender) throw new SenderTokenError('not_found', 'Sender account not found.')
  const clientId = env('GMAIL_CLIENT_ID') || sender.gmail_client_id
  const clientSecret = env('GMAIL_CLIENT_SECRET') || sender.gmail_client_secret
  if (!clientId || !clientSecret || !sender.gmail_refresh_token) {
    throw new SenderTokenError('not_configured', 'Sender account is missing Gmail OAuth credentials.')
  }
  let accessToken: string
  try {
    accessToken = await refreshGmailAccessToken(clientId, clientSecret, sender.gmail_refresh_token)
  } catch (err) {
    if (err instanceof GmailTokenError && err.needsReconnect) {
      await setNeedsReconnect(sender.id, true)
      throw new SenderTokenError('reconnect', `Gmail access for ${sender.email} has expired or was revoked. Reconnect the account.`, err)
    }
    throw new SenderTokenError('unavailable', `Could not refresh the Gmail access token: ${messageOf(err)}`, err)
  }
  if (sender.needs_reconnect) await setNeedsReconnect(sender.id, false)
  return { sender: { id: sender.id, name: sender.name, email: sender.email }, accessToken }
}

export function senderTokenApiError(err: unknown): unknown {
  if (!(err instanceof SenderTokenError)) return err
  switch (err.problem) {
    case 'not_found':
      return notFound(err.message)
    case 'not_configured':
      return badRequest(err.message)
    case 'reconnect':
      return badRequest(err.message, { needs_reconnect: true })
    case 'unavailable':
      return new ApiError(502, err.message, {}, err.cause)
  }
}
