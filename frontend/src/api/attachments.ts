import { supabase } from '../lib/supabase'
import type { Attachment } from '../types'

const BUCKET = 'attachments'
export const MAX_ATTACHMENTS = 10
export const MAX_ATTACHMENT_BYTES = 15 * 1024 * 1024

const BLOCKED_EXTENSIONS = new Set([
  'ade', 'adp', 'apk', 'appx', 'appxbundle', 'bat', 'cab', 'chm', 'cmd', 'com', 'cpl', 'diagcab', 'diagcfg',
  'diagpack', 'dll', 'dmg', 'ex', 'ex_', 'exe', 'hta', 'img', 'ins', 'iso', 'isp', 'jar', 'jnlp', 'js', 'jse', 'lib',
  'lnk', 'mde', 'mjs', 'msc', 'msi', 'msix', 'msixbundle', 'msp', 'mst', 'nsh', 'pif', 'ps1', 'scr', 'sct', 'shb',
  'sys', 'vb', 'vbe', 'vbs', 'vhd', 'vxd', 'wsc', 'wsf', 'wsh', 'xll',
])

export function blockedByGmail(name: string): boolean {
  const dot = name.lastIndexOf('.')
  return dot >= 0 && BLOCKED_EXTENSIONS.has(name.slice(dot + 1).toLowerCase())
}

export function attachmentsSize(files: Pick<Attachment, 'size'>[]): number {
  return files.reduce((sum, file) => sum + file.size, 0)
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1).replace(/\.0$/, '')} MB`
}

function storageName(name: string): string {
  const dot = name.lastIndexOf('.')
  const base = (dot > 0 ? name.slice(0, dot) : name).normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w.-]+/g, '_').replace(/^[_.]+|_+$/g, '')
  const ext = dot > 0 ? name.slice(dot + 1).replace(/[^\w]+/g, '').slice(0, 12) : ''
  return `${base.slice(0, 80) || 'file'}${ext ? `.${ext}` : ''}`
}

export async function uploadAttachment(file: File): Promise<Attachment> {
  const { data: session } = await supabase.auth.getSession()
  const owner = session.session?.user.id
  if (!owner) throw new Error('Sign in again to attach files.')
  const path = `${owner}/${crypto.randomUUID()}/${storageName(file.name)}`
  const type = file.type || 'application/octet-stream'
  const { error } = await supabase.storage.from(BUCKET).upload(path, file, { contentType: type, upsert: false })
  if (error) throw new Error(`Couldn't upload "${file.name}". ${error.message}`)
  return { path, name: file.name.slice(0, 200), size: file.size, type }
}

export function attachmentRefs(files: Attachment[]): Pick<Attachment, 'path' | 'name'>[] {
  return files.map(({ path, name }) => ({ path, name }))
}
