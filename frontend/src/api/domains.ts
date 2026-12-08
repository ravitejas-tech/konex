import { createRecord, deleteRecord, listRecords } from './records'
import api from './client'
import type { Domain } from '../types'

export type PocketBaseDomain = Omit<Domain, 'id'> & { id: string }

export function listDomains(): Promise<PocketBaseDomain[]> {
  return listRecords<PocketBaseDomain>('domains', { sort: 'domain' })
}

export async function createDomain(body: { domain: string; dkim_selector: string }): Promise<PocketBaseDomain> {
  const domain = body.domain
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .split('/')[0]
  return createRecord<PocketBaseDomain>('domains', {
    ...body,
    domain,
    created: new Date().toISOString(),
  })
}

export function deleteDomain(id: string): Promise<void> {
  return deleteRecord('domains', id)
}

export async function checkDomain(id: string): Promise<PocketBaseDomain> {
  const { data } = await api.post<PocketBaseDomain>(`/domains/${encodeURIComponent(id)}/check`)
  return data
}
