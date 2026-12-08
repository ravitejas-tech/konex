import { createClient } from '@supabase/supabase-js'

const supabaseUrl = (import.meta.env.VITE_SUPABASE_URL ?? '').replace(/\/+$/, '')
const publishableKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? ''

if (!supabaseUrl || !publishableKey) {
  throw new Error('VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY must be set.')
}

export const supabase = createClient(supabaseUrl, publishableKey, {
  auth: { persistSession: true, autoRefreshToken: true, storageKey: 'konex-session' },
})

export const functionsBaseUrl = `${supabaseUrl}/functions/v1/api`

export const BUCKETS = {
  brandAssets: 'brand-assets',
  socialPosts: 'social-posts',
} as const

export function publicFileUrl(bucket: string, recordId: string, filename: string): string {
  if (!filename) return ''
  return `${supabaseUrl}/storage/v1/object/public/${bucket}/${recordId}/${encodeURIComponent(filename)}`
}

const ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789'

export function storedFileName(original: string): string {
  const dot = original.lastIndexOf('.')
  const ext = dot > 0 ? original.slice(dot).toLowerCase().replace(/[^a-z0-9.]/g, '') : ''
  const base =
    (dot > 0 ? original.slice(0, dot) : original)
      .toLowerCase()
      .replace(/[^a-z0-9_]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 100) || 'file'
  const random = Array.from(crypto.getRandomValues(new Uint8Array(10)), (b) => ALPHABET[b % ALPHABET.length]).join('')
  return `${base}_${random}${ext}`
}

export async function uploadRecordFile(bucket: string, recordId: string, file: File): Promise<string> {
  const filename = storedFileName(file.name)
  const { error } = await supabase.storage
    .from(bucket)
    .upload(`${recordId}/${filename}`, file, { contentType: file.type || undefined, upsert: false })
  if (error) throw new Error(error.message)
  return filename
}

export async function removeRecordFiles(bucket: string, recordId: string, filenames: string[]): Promise<void> {
  const paths = filenames.filter(Boolean).map((name) => `${recordId}/${name}`)
  if (paths.length === 0) return
  const { error } = await supabase.storage.from(bucket).remove(paths)
  if (error) throw new Error(error.message)
}
