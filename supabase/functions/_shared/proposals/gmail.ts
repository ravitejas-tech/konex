import type { Db } from '../db.ts'
import { env } from '../env.ts'
import { ApiError, badRequest, internal } from '../http.ts'

const GMAIL_API = 'https://gmail.googleapis.com/gmail/v1/users/me/'
const GMAIL_UPLOAD = 'https://gmail.googleapis.com/upload/gmail/v1/users/me/messages/send?uploadType=multipart'
const REQUEST_TIMEOUT_MS = 20_000
const SEND_TIMEOUT_MS = 90_000
const MAX_GMAIL_RESPONSE = 40 * 1024 * 1024

export interface SenderAccount {
  id: string
  name: string
  email: string
  gmail_client_id: string
  gmail_client_secret: string
  gmail_refresh_token: string
}

export interface GmailPart {
  mimeType?: string
  filename?: string
  headers?: { name?: string; value?: string }[]
  body?: { attachmentId?: string; size?: number; data?: string }
  parts?: GmailPart[]
}

export interface GmailMessage {
  id?: string
  payload?: GmailPart
}

export interface ThreadAttachment {
  filename: string
  attachment_id: string
  mime_type: string
  size: number
}

export interface ThreadMessage {
  gmail_id: string
  sender: string
  to: string
  cc: string
  subject: string
  date: string
  body_html: string
  body_text: string
  is_outbound: boolean
  attachments: ThreadAttachment[]
}

export async function proposalSender(db: Db, senderAccount: string | null): Promise<SenderAccount> {
  let rows = senderAccount ? await db<SenderAccount[]>`select * from public.sender_accounts where id = ${senderAccount}` : []
  if (rows.length === 0) {
    rows = await db<SenderAccount[]>`select * from public.sender_accounts where is_default order by created limit 1`
  }
  if (rows.length === 0) throw badRequest('No sender account available to read this thread.')
  return rows[0]
}

export async function gmailAccessToken(sender: SenderAccount): Promise<string> {
  const clientId = env('GMAIL_CLIENT_ID') || sender.gmail_client_id
  const secret = env('GMAIL_CLIENT_SECRET') || sender.gmail_client_secret
  const refresh = sender.gmail_refresh_token
  if (!clientId || !secret || !refresh) {
    throw new ApiError(503, 'Sender Gmail OAuth credentials are missing; reconnect the account with Gmail read access.')
  }
  let response: Response
  try {
    response = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: clientId, client_secret: secret, refresh_token: refresh, grant_type: 'refresh_token' }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    })
  } catch (err) {
    throw internal('Gmail token exchange failed.', err)
  }
  if (response.status !== 200) {
    await response.body?.cancel()
    throw new ApiError(502, 'Gmail token exchange failed; reconnect the sender account.')
  }
  let token: { access_token?: string }
  try {
    token = await response.json()
  } catch (err) {
    throw internal('Invalid Gmail token response.', err)
  }
  if (!token.access_token) throw new ApiError(502, 'Gmail returned no access token.')
  return token.access_token
}

export async function gmailGet<T>(token: string, path: string): Promise<T> {
  let response: Response
  try {
    response = await fetch(GMAIL_API + path, {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    })
  } catch (err) {
    throw internal('Something went wrong while processing your request.', new Error(`Gmail request failed: ${err}`))
  }
  if (response.status !== 200) {
    await response.body?.cancel()
    throw new ApiError(502, `Gmail thread request returned HTTP ${response.status}.`)
  }
  const text = await response.text()
  if (text.length > MAX_GMAIL_RESPONSE) throw internal('Something went wrong while processing your request.', new Error('Gmail response too large'))
  try {
    return JSON.parse(text) as T
  } catch (err) {
    throw internal('Something went wrong while processing your request.', new Error(`decode Gmail response: ${err}`))
  }
}

export function decodeBase64URL(data: string): Uint8Array<ArrayBuffer> {
  const clean = data.replace(/=+$/, '')
  if (!/^[A-Za-z0-9_-]*$/.test(clean) || clean.length % 4 === 1) throw new Error('illegal base64 data')
  const binary = atob(clean.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (clean.length % 4)) % 4))
  return Uint8Array.from(binary, (ch) => ch.charCodeAt(0))
}

export function addressOf(value: string): string {
  const angle = /<([^<>]*)>\s*$/.exec(value)
  const address = (angle ? angle[1] : value).trim()
  return /^[^@\s<>]+@[^@\s<>]+$/.test(address) ? address : ''
}

export function parseGmailMessage(raw: GmailMessage, senderEmail: string): ThreadMessage {
  const message: ThreadMessage = {
    gmail_id: raw.id ?? '', sender: '', to: '', cc: '', subject: '', date: '', body_html: '', body_text: '',
    is_outbound: false, attachments: [],
  }
  for (const header of raw.payload?.headers ?? []) {
    const value = header.value ?? ''
    switch ((header.name ?? '').toLowerCase()) {
      case 'from':
        message.sender = value
        break
      case 'to':
        message.to = value
        break
      case 'cc':
        message.cc = value
        break
      case 'subject':
        message.subject = value
        break
      case 'date':
        message.date = value
        break
    }
  }
  const from = addressOf(message.sender)
  message.is_outbound = from !== '' && from.toLowerCase() === senderEmail.toLowerCase()
  const decoder = new TextDecoder('utf-8')
  const walk = (part: GmailPart) => {
    const mime = part.mimeType ?? ''
    if (part.filename && part.body?.attachmentId) {
      message.attachments.push({
        filename: part.filename, attachment_id: part.body.attachmentId, mime_type: mime, size: part.body.size ?? 0,
      })
    } else if (part.body?.data && (mime === 'text/html' || mime === 'text/plain')) {
      let decoded: Uint8Array
      try {
        decoded = decodeBase64URL(part.body.data)
      } catch (err) {
        throw new Error(`decode Gmail message body: ${err}`)
      }
      if (mime === 'text/html' && message.body_html === '') message.body_html = decoder.decode(decoded)
      if (mime === 'text/plain' && message.body_text === '') message.body_text = decoder.decode(decoded)
    }
    for (const child of part.parts ?? []) walk(child)
  }
  walk(raw.payload ?? {})
  return message
}

export function replyDescription(message: ThreadMessage): string {
  const text = message.body_text || message.body_html
  let snippet = Array.from(text.split(/\s+/).filter(Boolean).join(' '))
  if (snippet.length > 200) snippet = [...snippet.slice(0, 197), '.', '.', '.']
  let description = 'Reply received from ' + message.sender
  if (snippet.length > 0) description += '\n\nPreview: ' + snippet.join('')
  return description
}

export interface SentMessage {
  id: string
  threadId: string
}

export async function sendGmailUpload(token: string, raw: string, threadId: string): Promise<SentMessage> {
  const boundary = `konex-upload-${crypto.randomUUID()}`
  const metadata = JSON.stringify(threadId ? { threadId } : {})
  const body = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadata}\r\n` +
    `--${boundary}\r\nContent-Type: message/rfc822\r\n\r\n${raw}\r\n--${boundary}--\r\n`
  let response: Response
  try {
    response = await fetch(GMAIL_UPLOAD, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': `multipart/related; boundary=${boundary}` },
      body,
      signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
    })
  } catch (err) {
    throw new ApiError(502, 'Gmail could not be reached; no email was sent.', {}, err)
  }
  if (response.status < 200 || response.status >= 300) {
    const detail = (await response.text()).slice(0, 2048).trim()
    throw new ApiError(502, `Gmail rejected the proposal email (HTTP ${response.status}); no email was sent.`, {}, new Error(detail))
  }
  const sent = await response.json().catch(() => ({})) as { id?: string; threadId?: string }
  return { id: String(sent.id ?? ''), threadId: String(sent.threadId ?? '') }
}

export async function sentMessageIdHeader(token: string, messageId: string): Promise<string> {
  try {
    const message = await gmailGet<GmailMessage>(
      token,
      `messages/${encodeURIComponent(messageId)}?format=metadata&metadataHeaders=Message-ID`,
    )
    const header = (message.payload?.headers ?? []).find((h) => (h.name ?? '').toLowerCase() === 'message-id')
    return header?.value?.trim() ?? ''
  } catch {
    return ''
  }
}
