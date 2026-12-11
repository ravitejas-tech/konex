import type { Db } from '../db.ts'
import { badRequest } from '../http.ts'

export const ATTACHMENT_BUCKET = 'attachments'
export const MAX_ATTACHMENTS = 10
export const MAX_ATTACHMENT_BYTES = 15 * 1024 * 1024
const MAX_NAME_LENGTH = 200

const BLOCKED_EXTENSIONS = new Set([
  'ade', 'adp', 'apk', 'appx', 'appxbundle', 'bat', 'cab', 'chm', 'cmd', 'com', 'cpl', 'diagcab', 'diagcfg',
  'diagpack', 'dll', 'dmg', 'ex', 'ex_', 'exe', 'hta', 'img', 'ins', 'iso', 'isp', 'jar', 'jnlp', 'js', 'jse', 'lib',
  'lnk', 'mde', 'mjs', 'msc', 'msi', 'msix', 'msixbundle', 'msp', 'mst', 'nsh', 'pif', 'ps1', 'scr', 'sct', 'shb',
  'sys', 'vb', 'vbe', 'vbs', 'vhd', 'vxd', 'wsc', 'wsf', 'wsh', 'xll',
])

export type Attachment = {
  path: string
  name: string
  size: number
  type: string
}

export interface AttachmentRef {
  path: string
  name: string
}

export function blockedByGmail(name: string): boolean {
  const dot = name.lastIndexOf('.')
  return dot >= 0 && BLOCKED_EXTENSIONS.has(name.slice(dot + 1).toLowerCase())
}

export function cleanAttachmentName(name: string): string {
  return name.replace(/\p{Cc}/gu, ' ').replace(/[\\/]/g, '_').trim().slice(0, MAX_NAME_LENGTH)
}

export function parseAttachmentRefs(value: unknown, message: string): AttachmentRef[] | undefined {
  if (value === undefined || value === null) return undefined
  if (!Array.isArray(value)) throw badRequest(message)
  if (value.length > MAX_ATTACHMENTS) throw badRequest(`Attach up to ${MAX_ATTACHMENTS} files.`)
  const refs: AttachmentRef[] = []
  for (const item of value) {
    if (typeof item !== 'object' || item === null) throw badRequest(message)
    const { path, name } = item as Record<string, unknown>
    if (typeof path !== 'string' || typeof name !== 'string') throw badRequest(message)
    const clean = cleanAttachmentName(name)
    if (path === '' || clean === '') throw badRequest(message)
    if (blockedByGmail(clean)) throw badRequest(`Gmail doesn't allow files like "${clean}".`)
    if (!refs.some((ref) => ref.path === path)) refs.push({ path, name: clean })
  }
  return refs
}

export async function resolveAttachments(db: Db, owner: string, refs: AttachmentRef[]): Promise<Attachment[]> {
  if (refs.length === 0) return []
  if (refs.some((ref) => !ref.path.startsWith(`${owner}/`))) throw badRequest('One of the attached files is not yours.')
  const rows = await db<{ name: string; size: string | null; type: string | null }[]>`
    select o.name, o.metadata ->> 'size' as size, o.metadata ->> 'mimetype' as type
    from storage.objects o
    where o.bucket_id = ${ATTACHMENT_BUCKET} and o.name in ${db(refs.map((ref) => ref.path))}
  `
  const stored = new Map(rows.map((row) => [row.name, row]))
  const out: Attachment[] = []
  for (const ref of refs) {
    const row = stored.get(ref.path)
    if (!row) throw badRequest(`"${ref.name}" didn't finish uploading. Remove it and add it again.`)
    out.push({ path: ref.path, name: ref.name, size: Number(row.size ?? 0) || 0, type: row.type ?? '' })
  }
  const total = out.reduce((sum, file) => sum + file.size, 0)
  if (total > MAX_ATTACHMENT_BYTES) throw badRequest('Attachments can add up to 15 MB per email.')
  return out
}

export function storedAttachments(value: unknown): Attachment[] {
  if (!Array.isArray(value)) return []
  return value.flatMap((item) => {
    if (typeof item !== 'object' || item === null) return []
    const { path, name, size, type } = item as Record<string, unknown>
    if (typeof path !== 'string' || typeof name !== 'string') return []
    return [{ path, name, size: typeof size === 'number' ? size : 0, type: typeof type === 'string' ? type : '' }]
  })
}
