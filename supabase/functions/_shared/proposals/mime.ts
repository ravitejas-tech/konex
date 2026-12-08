import { base64Lines, isValidEmail, qEncode } from '../gmail.ts'

export interface MailAddress {
  name: string
  email: string
}

export interface MailAttachment {
  filename: string
  contentType: string
  content: Uint8Array
}

export interface ProposalMail {
  from: MailAddress
  to: MailAddress
  cc: string[]
  bcc: string[]
  subject: string
  html: string
  text: string
  messageId: string
  inReplyTo: string
  attachments: MailAttachment[]
}

const SPECIALS = /[()<>\[\]:;@\\,."]/

function headerValue(value: string): string {
  return value.replace(/[\r\n]+/g, ' ')
}

export function formatAddress(address: MailAddress): string {
  if (!isValidEmail(address.email)) throw new Error('invalid email address')
  const name = headerValue(address.name).trim()
  if (name === '') return address.email
  if (!/^[\x20-\x7e]*$/.test(name)) return `${qEncode(name)} <${address.email}>`
  if (SPECIALS.test(name)) return `"${name.replace(/["\\]/g, '\\$&')}" <${address.email}>`
  return `${name} <${address.email}>`
}

function quotedParam(key: string, value: string): string {
  const clean = headerValue(value)
  if (/^[\x20-\x7e]*$/.test(clean)) return `${key}="${clean.replace(/["\\]/g, '\\$&')}"`
  return `${key}*=UTF-8''${encodeURIComponent(clean).replace(/['()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase())}`
}

export function contentDisposition(kind: 'inline' | 'attachment', filename: string): string {
  return `${kind}; ${quotedParam('filename', filename)}`
}

function boundary(kind: string): string {
  const random = Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join('')
  return `konex-${kind}-${random}`
}

function bodyPart(html: string, text: string): string {
  if (text === '') {
    return 'Content-Type: text/html; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n' + base64Lines(html)
  }
  const alt = boundary('alt')
  return `Content-Type: multipart/alternative; boundary="${alt}"\r\n\r\n` +
    `--${alt}\r\nContent-Type: text/plain; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n` + base64Lines(text) +
    `--${alt}\r\nContent-Type: text/html; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n` + base64Lines(html) +
    `--${alt}--\r\n`
}

function attachmentPart(file: MailAttachment): string {
  const type = /^[\w.+-]+\/[\w.+-]+$/.test(file.contentType) ? file.contentType : 'application/octet-stream'
  return `Content-Type: ${type}; ${quotedParam('name', file.filename)}\r\n` +
    `Content-Disposition: ${contentDisposition('attachment', file.filename)}\r\n` +
    'Content-Transfer-Encoding: base64\r\n\r\n' + base64Lines(file.content)
}

export function buildProposalMime(mail: ProposalMail): string {
  const headers = [
    `From: ${formatAddress(mail.from)}`,
    `To: ${formatAddress(mail.to)}`,
  ]
  if (mail.cc.length) headers.push(`Cc: ${mail.cc.map((email) => formatAddress({ name: '', email })).join(', ')}`)
  if (mail.bcc.length) headers.push(`Bcc: ${mail.bcc.map((email) => formatAddress({ name: '', email })).join(', ')}`)
  headers.push(`Subject: ${qEncode(headerValue(mail.subject))}`)
  if (mail.messageId) headers.push(`Message-ID: ${headerValue(mail.messageId)}`)
  if (mail.inReplyTo) {
    headers.push(`In-Reply-To: ${headerValue(mail.inReplyTo)}`)
    headers.push(`References: ${headerValue(mail.inReplyTo)}`)
  }
  headers.push('MIME-Version: 1.0')
  const head = headers.join('\r\n') + '\r\n'
  if (mail.attachments.length === 0) return head + bodyPart(mail.html, mail.text)
  const mixed = boundary('mixed')
  let message = head + `Content-Type: multipart/mixed; boundary="${mixed}"\r\n\r\n`
  message += `--${mixed}\r\n` + bodyPart(mail.html, mail.text)
  for (const file of mail.attachments) message += `--${mixed}\r\n` + attachmentPart(file)
  return message + `--${mixed}--\r\n`
}

export function newMessageId(senderEmail: string): string {
  const domain = senderEmail.split('@')[1] || 'konex.local'
  return `<konex.${crypto.randomUUID()}@${domain}>`
}
