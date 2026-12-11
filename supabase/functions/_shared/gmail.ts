const EMAIL_PATTERN = /^[^@\s]+@[^@\s]+\.[^@\s]+$/
const TEMPLATE_TOKEN = /\{\s*([a-zA-Z0-9_]+)\s*\}/g

export class GmailTokenError extends Error {
  constructor(public code: string, public status: number) {
    super(`${code || 'token exchange rejected'} (HTTP ${status})`)
  }

  get needsReconnect(): boolean {
    return this.code === 'invalid_grant'
  }
}

export async function refreshGmailAccessToken(clientId: string, clientSecret: string, refreshToken: string): Promise<string> {
  const response = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'refresh_token',
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: refreshToken,
    }),
    signal: AbortSignal.timeout(15_000),
  })
  let result: { access_token?: string; error?: string }
  try {
    result = await response.json()
  } catch {
    throw new Error(`token endpoint returned an invalid response (HTTP ${response.status})`)
  }
  if (!response.ok || !result.access_token) {
    throw new GmailTokenError(typeof result.error === 'string' ? result.error : '', response.status)
  }
  return result.access_token
}

export async function sendGmailMessage(accessToken: string, raw: string, threadId = ''): Promise<{ id: string; threadId: string }> {
  const body: Record<string, string> = { raw }
  if (threadId) body.threadId = threadId
  const response = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
    method: 'POST',
    headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(20_000),
  })
  if (!response.ok) {
    const detail = (await response.text()).slice(0, 4096).trim()
    throw new Error(`Gmail API rejected message (HTTP ${response.status}): ${detail}`)
  }
  const sent = await response.json().catch(() => ({}))
  return { id: String(sent.id ?? ''), threadId: String(sent.threadId ?? '') }
}

export async function sendGmailMime(accessToken: string, mime: string): Promise<{ id: string; threadId: string }> {
  const response = await fetch('https://gmail.googleapis.com/upload/gmail/v1/users/me/messages/send?uploadType=media', {
    method: 'POST',
    headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'message/rfc822' },
    body: mime,
    signal: AbortSignal.timeout(60_000),
  })
  if (!response.ok) {
    const detail = (await response.text()).slice(0, 4096).trim()
    throw new Error(`Gmail API rejected message (HTTP ${response.status}): ${detail}`)
  }
  const sent = await response.json().catch(() => ({}))
  return { id: String(sent.id ?? ''), threadId: String(sent.threadId ?? '') }
}

export async function sendGmail(accessToken: string, mime: string, hasAttachments: boolean): Promise<{ id: string; threadId: string }> {
  return hasAttachments ? await sendGmailMime(accessToken, mime) : await sendGmailMessage(accessToken, base64URL(mime))
}

export function emailSafeFormat(template: string, variables: Record<string, string>): string {
  return template.replace(TEMPLATE_TOKEN, (match, token: string) => {
    for (const [key, value] of Object.entries(variables)) {
      if (key.toLowerCase() === token.toLowerCase()) return value
    }
    return match
  })
}

export function qEncode(value: string): string {
  if (/^[\x20-\x7e\t]*$/.test(value)) return value
  const bytes = new TextEncoder().encode(value)
  let out = ''
  for (const b of bytes) {
    const ch = String.fromCharCode(b)
    if (b === 0x20) out += '_'
    else if (/[A-Za-z0-9!*+\-/]/.test(ch)) out += ch
    else out += '=' + b.toString(16).toUpperCase().padStart(2, '0')
  }
  return `=?UTF-8?q?${out}?=`
}

export function base64Lines(content: Uint8Array | string): string {
  const bytes = typeof content === 'string' ? new TextEncoder().encode(content) : content
  let binary = ''
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  const encoded = btoa(binary)
  const lines: string[] = []
  for (let i = 0; i < encoded.length; i += 76) lines.push(encoded.slice(i, i + 76))
  return lines.length ? lines.join('\r\n') + '\r\n' : ''
}

export function base64URL(content: string | Uint8Array): string {
  const bytes = typeof content === 'string' ? new TextEncoder().encode(content) : content
  let binary = ''
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export function isValidEmail(value: string): boolean {
  return EMAIL_PATTERN.test(value) && !/[\r\n<>,;"]/.test(value)
}

export interface MailAddress {
  name: string
  email: string
}

export interface MailAttachment {
  name: string
  type: string
  base64: string
}

const MIME_TYPE = /^[a-z0-9][a-z0-9!#$&^_.+-]*\/[a-z0-9][a-z0-9!#$&^_.+-]*$/i

export function mailAttachment(name: string, type: string, content: Uint8Array): MailAttachment {
  return { name, type, base64: base64Lines(content) }
}

function headerWord(value: string): string {
  const clean = value.replace(/\p{Cc}/gu, ' ').trim() || 'attachment'
  if (/^[\x20-\x7e]*$/.test(clean) && !/["\\]/.test(clean)) return clean
  return `=?UTF-8?B?${btoa(String.fromCharCode(...new TextEncoder().encode(clean)))}?=`
}

function boundary(kind: string): string {
  return `konex-${kind}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`
}

function bodyPart(bodyHTML: string, bodyText: string): string {
  if (bodyText === '') {
    return 'Content-Type: text/html; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n' + base64Lines(bodyHTML)
  }
  const alt = boundary('alt')
  let part = `Content-Type: multipart/alternative; boundary="${alt}"\r\n\r\n`
  part += `--${alt}\r\nContent-Type: text/plain; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n`
  part += base64Lines(bodyText)
  part += `--${alt}\r\nContent-Type: text/html; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n`
  part += base64Lines(bodyHTML)
  part += `--${alt}--\r\n`
  return part
}

function attachmentPart(file: MailAttachment): string {
  const type = MIME_TYPE.test(file.type) ? file.type.toLowerCase() : 'application/octet-stream'
  const name = headerWord(file.name)
  return `Content-Type: ${type}; name="${name}"\r\n` +
    `Content-Disposition: attachment; filename="${name}"\r\n` +
    'Content-Transfer-Encoding: base64\r\n\r\n' +
    file.base64
}

export function buildEmailBlastMime(
  variables: Record<string, string>,
  subject: string,
  bodyHTML: string,
  bodyText: string,
  senderName: string,
  senderEmail: string,
  to?: MailAddress,
  attachments: MailAttachment[] = [],
): string {
  const email = (to?.email ?? variables.email ?? '').trim()
  if (!isValidEmail(email)) throw new Error('invalid recipient email address')
  const sender = senderEmail.trim()
  if (!isValidEmail(sender) || sender !== senderEmail) throw new Error('invalid sender email address')
  variables.sender_name = senderName
  variables.sender_email = senderEmail
  subject = emailSafeFormat(subject, variables)
  bodyHTML = emailSafeFormat(bodyHTML, variables)
  bodyText = emailSafeFormat(bodyText, variables)
  const toName = to ? to.name : emailSafeFormat(variables.name ?? '', variables)
  let message = ''
  message += `To: ${qEncode(toName)} <${email}>\r\n`
  message += `From: ${qEncode(senderName)} <${senderEmail}>\r\n`
  message += `Subject: ${qEncode(subject)}\r\n`
  message += 'MIME-Version: 1.0\r\n'
  if (attachments.length === 0) return message + bodyPart(bodyHTML, bodyText)
  const mixed = boundary('mixed')
  message += `Content-Type: multipart/mixed; boundary="${mixed}"\r\n\r\n`
  message += `--${mixed}\r\n` + bodyPart(bodyHTML, bodyText)
  for (const file of attachments) message += `--${mixed}\r\n` + attachmentPart(file)
  message += `--${mixed}--\r\n`
  return message
}

export function buildEmailBlastMessage(
  variables: Record<string, string>,
  subject: string,
  bodyHTML: string,
  bodyText: string,
  senderName: string,
  senderEmail: string,
  to?: MailAddress,
): string {
  return base64URL(buildEmailBlastMime(variables, subject, bodyHTML, bodyText, senderName, senderEmail, to))
}
