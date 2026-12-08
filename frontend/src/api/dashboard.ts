import api from './client'
import type { EmailBlastStatus, LeadStatus } from '../types'

interface PocketBaseList<T> {
  items: T[]
  totalItems: number
}

export interface DashboardStats {
  total: number
  by_status: Partial<Record<LeadStatus, number>>
}

export interface DashboardEmailBlast {
  id: string
  name: string
  status: EmailBlastStatus
  total_sent: number
  total_failed: number
  created: string
}

async function countLeads(filter?: string): Promise<number> {
  const { data } = await api.get<PocketBaseList<never>>('/collections/leads/records', {
    params: { page: 1, perPage: 1, filter },
  })
  return data.totalItems
}

export async function getDashboardStats(): Promise<DashboardStats> {
  const statuses: LeadStatus[] = ['new', 'contacted', 'replied', 'interested', 'converted', 'unsubscribed']
  const [total, ...counts] = await Promise.all([
    countLeads(),
    ...statuses.map(status => countLeads(`status = '${status}'`)),
  ])

  return {
    total,
    by_status: Object.fromEntries(statuses.map((status, index) => [status, counts[index]])),
  }
}

export async function getRecentEmailBlasts(): Promise<DashboardEmailBlast[]> {
  const blasts: DashboardEmailBlast[] = []
  let page = 1
  let totalPages = 1
  do {
    const { data } = await api.get<PocketBaseList<DashboardEmailBlast>>('/collections/email_blasts/records', {
      params: { page, perPage: 500, sort: '-created' },
    })
    blasts.push(...data.items)
    totalPages = Math.ceil(data.totalItems / 500)
    page += 1
  } while (page <= totalPages)
  return blasts
}
