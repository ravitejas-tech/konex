import type { Db } from '../db.ts'
import { internal } from '../http.ts'
import { BUCKETS, downloadFile, removeFiles, uploadFile } from '../storage.ts'
import type { ProposalUpload } from './input.ts'
import { isSafeFilename } from './input.ts'
import { contentDisposition, type MailAttachment } from './mime.ts'

const STORAGE_ROOT = 'konex/proposals/'
const INLINE_TYPES = new Set([
  'application/pdf', 'image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/avif', 'text/plain',
  'video/mp4', 'audio/mpeg',
])

export function proposalFolder(p: { id: string; storage_path: string; folder_slug: string }): string {
  if (p.storage_path) return p.storage_path
  return STORAGE_ROOT + (p.folder_slug ? `${p.id}-${p.folder_slug}` : p.id)
}

export function attachmentKey(folder: string, name: string): string {
  return `${folder}/attachments/${name}`
}

export async function attachmentNamesByFolder(db: Db, folders: string[]): Promise<Map<string, string[]>> {
  const result = new Map<string, string[]>(folders.map((folder) => [folder, []]))
  if (folders.length === 0) return result
  const prefixes = [...new Set(folders.map((folder) => `${folder}/attachments/`))]
  const rows = await db<{ prefix: string; name: string }[]>`
    select p.prefix, o.name
    from unnest(${db.array(prefixes)}::text[]) as p(prefix)
    join storage.objects o on o.bucket_id = ${BUCKETS.proposals} and starts_with(o.name, p.prefix)
  `
  for (const row of rows) {
    const name = row.name.slice(row.prefix.length)
    if (!isSafeFilename(name)) continue
    result.get(row.prefix.slice(0, -'/attachments/'.length))?.push(name)
  }
  for (const names of result.values()) names.sort()
  return result
}

export async function attachmentNames(db: Db, folder: string): Promise<string[]> {
  return (await attachmentNamesByFolder(db, [folder])).get(folder) ?? []
}

export async function saveUploads(db: Db, folder: string, uploads: ProposalUpload[]): Promise<void> {
  for (const file of uploads) {
    await uploadFile(BUCKETS.proposals, attachmentKey(folder, file.name), file.content, file.contentType, true)
  }
  const keep = new Set(uploads.map((file) => file.name))
  const stale = (await attachmentNames(db, folder)).filter((name) => !keep.has(name))
  try {
    await removeFiles(BUCKETS.proposals, stale.map((name) => attachmentKey(folder, name)))
  } catch (err) {
    throw internal('Could not replace old attachment.', err)
  }
}

export async function loadAttachments(db: Db, folder: string): Promise<MailAttachment[]> {
  const files: MailAttachment[] = []
  for (const name of await attachmentNames(db, folder)) {
    const blob = await downloadFile(BUCKETS.proposals, attachmentKey(folder, name))
    if (!blob) continue
    files.push({ filename: name, contentType: blob.type || 'application/octet-stream', content: new Uint8Array(await blob.arrayBuffer()) })
  }
  return files
}

export function serveFile(blob: Blob, filename: string): Response {
  const type = blob.type || 'application/octet-stream'
  const kind = INLINE_TYPES.has(type.split(';')[0].trim().toLowerCase()) ? 'inline' : 'attachment'
  return new Response(blob, {
    status: 200,
    headers: {
      'Content-Type': type,
      'Content-Disposition': contentDisposition(kind, filename),
      'Content-Security-Policy': "default-src 'none'; media-src 'self'; style-src 'unsafe-inline'; sandbox",
      'Cache-Control': 'private, no-store',
    },
  })
}
