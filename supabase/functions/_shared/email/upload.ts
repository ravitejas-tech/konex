import type { Context } from 'hono'
import { badRequest } from '../http.ts'

export const CSV_MAX_SIZE = 10 << 20

const TOO_LARGE = `CSV upload exceeds the ${CSV_MAX_SIZE >> 20} MB size limit`
const REQUIRED = 'CSV file upload is required'
const UNREADABLE = 'could not read CSV upload'

export interface CSVUpload {
  content: Uint8Array
  filename: string
}

export function isMultipartForm(contentType: string): boolean {
  const [mediaType, ...params] = contentType.split(';')
  if (mediaType.trim().toLowerCase() !== 'multipart/form-data') return false
  return params.some((param) => {
    const [key, ...value] = param.split('=')
    return key.trim().toLowerCase() === 'boundary' && value.join('=').trim().replace(/^"|"$/g, '') !== ''
  })
}

async function readLimited(body: ReadableStream<Uint8Array> | null, limit: number): Promise<Uint8Array<ArrayBuffer>> {
  if (!body) return new Uint8Array()
  const chunks: Uint8Array[] = []
  let size = 0
  for await (const chunk of body) {
    size += chunk.length
    if (size > limit) throw badRequest(TOO_LARGE)
    chunks.push(chunk)
  }
  const out = new Uint8Array(size)
  let offset = 0
  for (const chunk of chunks) {
    out.set(chunk, offset)
    offset += chunk.length
  }
  return out
}

export async function readEmailCSVUpload(c: Context): Promise<CSVUpload> {
  const contentType = c.req.header('content-type') ?? ''
  if (!isMultipartForm(contentType)) throw badRequest(REQUIRED)
  if (Number(c.req.header('content-length') ?? '0') > CSV_MAX_SIZE) throw badRequest(TOO_LARGE)
  const body = await readLimited(c.req.raw.body, CSV_MAX_SIZE)

  let form: FormData
  try {
    form = await new Response(body, { headers: { 'content-type': contentType } }).formData()
  } catch {
    throw badRequest(UNREADABLE)
  }
  const part = form.get('file')
  if (part === null) throw badRequest(REQUIRED)
  const upload: CSVUpload = typeof part === 'string'
    ? { content: new TextEncoder().encode(part), filename: '' }
    : { content: new Uint8Array(await part.arrayBuffer()), filename: part.name }
  if (upload.content.length > CSV_MAX_SIZE) throw badRequest(TOO_LARGE)
  if (upload.content.length === 0) throw badRequest('CSV file is empty')
  return upload
}
