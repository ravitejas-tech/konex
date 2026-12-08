import api from './client'

export interface PocketBasePage<T> {
  items: T[]
  page: number
  perPage: number
  totalItems: number
  totalPages: number
}

export function escapeFilterValue(value: string): string {
  return `'${value.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`
}

export async function listRecordPage<T>(
  collection: string,
  params: Record<string, string | number | undefined>,
): Promise<PocketBasePage<T>> {
  const { data } = await api.get<PocketBasePage<T>>(`/collections/${collection}/records`, { params })
  return data
}

export async function listRecords<T>(
  collection: string,
  params: Record<string, string | number | undefined> = {},
): Promise<T[]> {
  const items: T[] = []
  let page = 1
  let totalPages = 1
  do {
    const result = await listRecordPage<T>(collection, { ...params, page, perPage: 500 })
    items.push(...result.items)
    totalPages = result.totalPages
    page += 1
  } while (page <= totalPages)
  return items
}

export async function getRecord<T>(
  collection: string,
  id: string | number,
  params: Record<string, string | undefined> = {},
): Promise<T> {
  const { data } = await api.get<T>(`/collections/${collection}/records/${encodeURIComponent(String(id))}`, { params })
  return data
}

export async function createRecord<T>(
  collection: string,
  body: Record<string, unknown>,
): Promise<T> {
  const { data } = await api.post<T>(`/collections/${collection}/records`, body)
  return data
}

export async function updateRecord<T>(
  collection: string,
  id: string | number,
  body: Record<string, unknown>,
): Promise<T> {
  const { data } = await api.patch<T>(
    `/collections/${collection}/records/${encodeURIComponent(String(id))}`,
    body,
  )
  return data
}

export async function deleteRecord(collection: string, id: string | number): Promise<void> {
  await api.delete(`/collections/${collection}/records/${encodeURIComponent(String(id))}`)
}
