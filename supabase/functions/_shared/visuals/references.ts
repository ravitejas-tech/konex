import { sql } from '../db.ts'
import { BUCKETS, downloadFile } from '../storage.ts'
import type { VisualGenerator, VisualOptions } from './generators.ts'
import { type HiggsfieldClient, mediaContentType } from './higgsfield.ts'

const MAX_BRAND_REFERENCES = 4
const REFERENCE_LIMIT = 101 << 20

export interface UploadedReferences {
  images: string[]
  videos: string[]
  start: string
}

export interface ReferencePost {
  id: string
  visual: string
  references: string[]
}

async function readStored(bucket: string, recordID: string, name: string): Promise<Blob> {
  const blob = await downloadFile(bucket, `${recordID}/${name}`)
  if (!blob) throw new Error(`the file ${name} is missing from storage`)
  if (blob.size > REFERENCE_LIMIT) throw new Error(`the file ${name} is too large to use as a reference`)
  return blob
}

export async function gatherReferences(
  client: HiggsfieldClient,
  post: ReferencePost,
  generator: VisualGenerator,
  options: VisualOptions,
  signal?: AbortSignal,
): Promise<UploadedReferences> {
  const refs: UploadedReferences = { images: [], videos: [], start: '' }
  const upload = async (bucket: string, recordID: string, name: string) =>
    await client.uploadReference(await readStored(bucket, recordID, name), mediaContentType(name), signal)
  const maxImages = generator.startImage ? 1 : generator.maxImages

  if (options.use_current_visual && post.visual !== '' && maxImages > 0) {
    refs.images.push(await upload(BUCKETS.socialPosts, post.id, post.visual))
  }
  for (const name of post.references) {
    const isVideo = mediaContentType(name) === 'video/mp4'
    if ((isVideo && refs.videos.length >= generator.maxVideos) || (!isVideo && refs.images.length >= maxImages)) continue
    const url = await upload(BUCKETS.socialPosts, post.id, name)
    if (isVideo) refs.videos.push(url)
    else refs.images.push(url)
  }
  if (options.use_brand_references && refs.images.length < maxImages && !generator.startImage) {
    const limit = Math.min(MAX_BRAND_REFERENCES, maxImages - refs.images.length)
    const assets = await sql<{ id: string; image: string }[]>`
      select id, image from public.brand_assets where is_active order by sort_order, created limit ${limit}
    `
    for (const asset of assets) refs.images.push(await upload(BUCKETS.brandAssets, asset.id, asset.image))
  }
  if (generator.startImage && refs.images.length > 0) {
    refs.start = refs.images[0]
    refs.images = []
  }
  return refs
}
