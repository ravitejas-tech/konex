import api from './client'
import { deleteRecord, listRecords, updateRecord } from './records'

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

/** URL of a stored file, optionally a server-made thumbnail such as "400x0". */
export function fileUrl(collection: string, recordId: string, filename: string, thumb?: string): string {
  return `/api/files/${collection}/${recordId}/${encodeURIComponent(filename)}${thumb ? `?thumb=${thumb}` : ''}`
}

export async function getDesignSettings(): Promise<DesignSettings | null> {
  const items = await listRecords<DesignSettings>('design_settings', { filter: "name = 'default'" })
  return items[0] ?? null
}

export function updateDesignSettings(id: string, design_md: string, updated_by: string): Promise<DesignSettings> {
  return updateRecord<DesignSettings>('design_settings', id, { design_md, updated_by })
}

export function listBrandAssets(): Promise<BrandAsset[]> {
  return listRecords<BrandAsset>('brand_assets', { sort: 'sort_order,created' })
}

export async function uploadBrandAsset(file: File, sort_order: number): Promise<BrandAsset> {
  const form = new FormData()
  form.append('image', file)
  form.append('name', file.name.replace(/\.[^.]+$/, ''))
  form.append('is_active', 'true')
  form.append('sort_order', String(sort_order))
  const { data } = await api.post<BrandAsset>('/collections/brand_assets/records', form)
  return data
}

export function updateBrandAsset(id: string, body: Partial<Pick<BrandAsset, 'name' | 'description' | 'is_active' | 'sort_order'>>): Promise<BrandAsset> {
  return updateRecord<BrandAsset>('brand_assets', id, body)
}

export const deleteBrandAsset = (id: string) => deleteRecord('brand_assets', id)
