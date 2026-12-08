import { internal } from './http.ts'
import { admin } from './supabase.ts'
import { supabaseURL } from './env.ts'

export const BUCKETS = {
  brandAssets: 'brand-assets',
  socialPosts: 'social-posts',
  proposals: 'proposals',
} as const

const ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789'

function randomSuffix(length = 10): string {
  const bytes = crypto.getRandomValues(new Uint8Array(length))
  return Array.from(bytes, (b) => ALPHABET[b % ALPHABET.length]).join('')
}

export function storedFileName(original: string): string {
  const dot = original.lastIndexOf('.')
  const ext = dot > 0 ? original.slice(dot).toLowerCase().replace(/[^a-z0-9.]/g, '') : ''
  const base = (dot > 0 ? original.slice(0, dot) : original)
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 100) || 'file'
  return `${base}_${randomSuffix()}${ext}`
}

export function publicFileURL(bucket: string, recordId: string, filename: string): string {
  return `${supabaseURL()}/storage/v1/object/public/${bucket}/${recordId}/${encodeURIComponent(filename)}`
}

export async function uploadFile(
  bucket: string,
  path: string,
  body: Uint8Array | Blob | ReadableStream<Uint8Array>,
  contentType: string,
  upsert = false,
): Promise<void> {
  const { error } = await admin.storage.from(bucket).upload(path, body, { contentType, upsert, duplex: 'half' })
  if (error) throw internal(`Could not store ${path}.`, error)
}

export async function downloadFile(bucket: string, path: string): Promise<Blob | null> {
  const { data, error } = await admin.storage.from(bucket).download(path)
  if (error) {
    if (/not.?found|404/i.test(`${error.message} ${(error as { statusCode?: string }).statusCode ?? ''}`)) return null
    throw internal(`Could not read ${path}.`, error)
  }
  return data
}

export async function removeFiles(bucket: string, paths: string[]): Promise<void> {
  if (paths.length === 0) return
  const { error } = await admin.storage.from(bucket).remove(paths)
  if (error) throw internal('Could not delete stored files.', error)
}

export async function listFiles(bucket: string, prefix: string): Promise<string[]> {
  const { data, error } = await admin.storage.from(bucket).list(prefix, { limit: 1000, sortBy: { column: 'name', order: 'asc' } })
  if (error) throw internal(`Could not list ${prefix}.`, error)
  return (data ?? []).filter((item) => item.id !== null).map((item) => item.name)
}
