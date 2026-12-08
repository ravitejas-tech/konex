import { countRecords, listRecords } from './records'
import type { EmailBlastStatus, LeadStatus } from '../types'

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

export async function getDashboardStats(): Promise<DashboardStats> {
  const statuses: LeadStatus[] = ['new', 'contacted', 'replied', 'interested', 'converted', 'unsubscribed']
  const [total, ...counts] = await Promise.all([
    countRecords('leads'),
    ...statuses.map((status) => countRecords('leads', (q) => q.eq('status', status))),
  ])

  return {
    total,
    by_status: Object.fromEntries(statuses.map((status, index) => [status, counts[index]])),
  }
}

export function getRecentEmailBlasts(): Promise<DashboardEmailBlast[]> {
  return listRecords<DashboardEmailBlast>('email_blasts', {
    select: 'id,name,status,total_sent,total_failed,created',
    sort: '-created',
  })
}
