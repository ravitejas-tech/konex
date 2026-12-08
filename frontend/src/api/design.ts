import { BUCKETS, publicFileUrl, removeRecordFiles, uploadRecordFile } from '../lib/supabase'
import { createRecord, deleteRecord, getRecord, listRecords, updateRecord } from './records'

export interface DesignSettings {
  id: string
  name: string
  design_md: string
  updated_by?: string
  updated?: string
}

export interface BrandAsset {
  id: string
  name: string
  description?: string
  image: string
  is_active: boolean
  sort_order: number
  created?: string
}

const COLLECTION_BUCKETS: Record<string, string> = {
  brand_assets: BUCKETS.brandAssets,
  social_posts: BUCKETS.socialPosts,
}

export function fileUrl(collection: string, recordId: string, filename: string, _thumb?: string): string {
  return publicFileUrl(COLLECTION_BUCKETS[collection] ?? collection, recordId, filename)
}

export async function getDesignSettings(): Promise<DesignSettings | null> {
  const items = await listRecords<DesignSettings>('design_settings', { filter: (q) => q.eq('name', 'default') })
  return items[0] ?? null
}

export function updateDesignSettings(id: string, design_md: string, updated_by: string): Promise<DesignSettings> {
  return updateRecord<DesignSettings>('design_settings', id, { design_md, updated_by })
}

export function listBrandAssets(): Promise<BrandAsset[]> {
  return listRecords<BrandAsset>('brand_assets', { sort: 'sort_order,created' })
}

export async function uploadBrandAsset(file: File, sort_order: number): Promise<BrandAsset> {
  const id = crypto.randomUUID()
  const image = await uploadRecordFile(BUCKETS.brandAssets, id, file)
  try {
    return await createRecord<BrandAsset>('brand_assets', {
      id,
      image,
      name: file.name.replace(/\.[^.]+$/, ''),
      is_active: true,
      sort_order,
    })
  } catch (error) {
    await removeRecordFiles(BUCKETS.brandAssets, id, [image]).catch(() => undefined)
    throw error
  }
}

export function updateBrandAsset(id: string, body: Partial<Pick<BrandAsset, 'name' | 'description' | 'is_active' | 'sort_order'>>): Promise<BrandAsset> {
  return updateRecord<BrandAsset>('brand_assets', id, body)
}

export async function deleteBrandAsset(id: string): Promise<void> {
  const asset = await getRecord<BrandAsset>('brand_assets', id, 'id,image')
  await deleteRecord('brand_assets', id)
  await removeRecordFiles(BUCKETS.brandAssets, id, [asset.image]).catch(() => undefined)
}
