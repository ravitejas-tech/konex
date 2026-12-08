import api from './client'
import { escapeFilterValue, listRecords } from './records'

export interface ExpleeSyncResult {
  hot_leads: number
  leads_created: number
  leads_updated: number
  deals_created: number
  messages_added: number
  timeline_entries: number
  errors: string[]
}

export interface ExpleeSyncStatus {
  configured: boolean
  running: boolean
  last_run_at: string | null
  last_result: ExpleeSyncResult | null
  last_error: string
  interval_minutes: number
}

/** One email of a lead's synced outreach thread (oldest first). */
export interface LeadMessage {
  id: string
  lead: string
  source: string
  direction: 'sent' | 'reply'
  from_email: string
  to_email: string
  subject: string
  body_text: string
  intent: string
  sent_at: string
}

export async function getExpleeStatus(): Promise<ExpleeSyncStatus> {
  const { data } = await api.get<ExpleeSyncStatus>('/explee/status')
  return data
}

export async function syncExplee(): Promise<ExpleeSyncResult> {
  const { data } = await api.post<ExpleeSyncResult>('/explee/sync')
  return data
}

export function listLeadMessages(leadId: string): Promise<LeadMessage[]> {
  return listRecords<LeadMessage>('lead_messages', { filter: `lead = ${escapeFilterValue(leadId)}`, sort: 'sent_at' })
}
