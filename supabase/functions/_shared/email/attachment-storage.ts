import type { Db } from '../db.ts'
import { mailAttachment, type MailAttachment } from '../gmail.ts'
import { admin } from '../supabase.ts'
import { type Attachment, ATTACHMENT_BUCKET } from './attachments.ts'

export async function downloadAttachments(files: Attachment[]): Promise<MailAttachment[]> {
  const out: MailAttachment[] = []
  for (const file of files) {
    const { data, error } = await admin.storage.from(ATTACHMENT_BUCKET).download(file.path)
    if (error || !data) throw new Error(`attachment "${file.name}" could not be loaded: ${error?.message ?? 'no data'}`)
    out.push(mailAttachment(file.name, file.type || data.type, new Uint8Array(await data.arrayBuffer())))
  }
  return out
}

export async function removeUnusedAttachments(db: Db): Promise<number> {
  let removed = 0
  for (let round = 0; round < 20; round++) {
    const rows = await db<{ name: string }[]>`
      select o.name
      from storage.objects o
      where o.bucket_id = ${ATTACHMENT_BUCKET}
        and o.created_at < now() - interval '1 day'
        and not exists (
          select 1 from public.email_templates t, jsonb_array_elements(t.attachments) a(item)
          where a.item ->> 'path' = o.name
        )
        and not exists (
          select 1 from public.email_blasts b, jsonb_array_elements(b.attachments) a(item)
          where a.item ->> 'path' = o.name
        )
      order by o.created_at
      limit 100
    `
    if (rows.length === 0) break
    const { error } = await admin.storage.from(ATTACHMENT_BUCKET).remove(rows.map((row) => row.name))
    if (error) throw new Error(`could not remove unused attachments: ${error.message}`)
    removed += rows.length
    if (rows.length < 100) break
  }
  return removed
}
