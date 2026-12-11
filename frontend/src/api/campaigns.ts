import api from './client'
import { PAGE_SIZE } from '../lib/paging'
import type { Attachment, Campaign, CampaignRecipient, CampaignStatus } from '../types'
import { escapeLike, getRecord, listRecordPage, listRecords, orFilterValue } from './records'
import type { QueryFilter, RecordPage } from './records'

export type CampaignFilter = 'all' | CampaignStatus

export interface CampaignInput {
  name: string
  subject: string
  body_html: string
  body_text: string
  sender_account_id: string
  attachments?: Pick<Attachment, 'path' | 'name'>[]
  batch_size?: number
  delay_between_batches?: number
}

export type CampaignDetail = Campaign & { next_batch_at?: string | null }

function campaignFilter(status: CampaignFilter, search: string): QueryFilter | undefined {
  const term = search.trim()
  if (status === 'all' && !term) return undefined
  return (q) => {
    let query = q
    if (status !== 'all') query = query.eq('status', status)
    if (term) {
      const like = orFilterValue(`%${escapeLike(term)}%`)
      query = query.or(`name.ilike.${like},subject.ilike.${like}`)
    }
    return query
  }
}

export function listCampaigns({ page, status = 'all', search = '', perPage = PAGE_SIZE }: {
  page: number
  status?: CampaignFilter
  search?: string
  perPage?: number
}): Promise<RecordPage<Campaign>> {
  return listRecordPage<Campaign>('email_blasts', {
    page,
    perPage,
    sort: '-created',
    filter: campaignFilter(status, search),
  })
}

export async function campaignCounts(search = ''): Promise<Record<CampaignFilter, number>> {
  const rows = await listRecords<{ status: CampaignStatus }>('email_blasts', {
    select: 'status',
    filter: campaignFilter('all', search),
  })
  const out: Record<CampaignFilter, number> = { all: rows.length, sending: 0, paused: 0, draft: 0, completed: 0, failed: 0 }
  for (const row of rows) if (row.status in out) out[row.status]++
  return out
}

export function listSendingCampaigns(): Promise<Campaign[]> {
  return listRecords<Campaign>('email_blasts', { sort: '-created', filter: (q) => q.in('status', ['sending', 'paused']) })
}

export async function getCampaignRecord(id: string): Promise<Campaign> {
  const row = await getRecord<Campaign>('email_blasts', id)
  return { ...row, attachments: row.attachments ?? [] }
}

export async function getCampaign(id: string): Promise<CampaignDetail> {
  const { data } = await api.get<CampaignDetail & { sender_account_id?: string }>(`/email-blasts/${encodeURIComponent(id)}`)
  return { ...data, sender_account: data.sender_account_id ?? data.sender_account ?? null, attachments: data.attachments ?? [] }
}

export type RecipientFilter = 'all' | 'sent' | 'failed' | 'waiting'

export function listRecipients(campaignId: string, { page, filter = 'all' }: { page: number; filter?: RecipientFilter }): Promise<RecordPage<CampaignRecipient>> {
  return listRecordPage<CampaignRecipient>('email_blast_leads', {
    page,
    perPage: PAGE_SIZE,
    sort: 'seq',
    filter: (q) => {
      const query = q.eq('campaign', campaignId)
      if (filter === 'sent') return query.eq('sent', true)
      if (filter === 'failed') return query.eq('failed', true)
      if (filter === 'waiting') return query.eq('sent', false).eq('failed', false)
      return query
    },
  })
}

export async function listRecipientLeadIds(campaignId: string): Promise<string[]> {
  const rows = await listRecords<{ id: string; lead: string | null }>('email_blast_leads', {
    select: 'id,lead',
    filter: (q) => q.eq('campaign', campaignId),
  })
  return rows.flatMap((row) => (row.lead ? [row.lead] : []))
}

export async function createCampaign(input: CampaignInput): Promise<Campaign> {
  const { data } = await api.post<Campaign>('/email-blasts', input)
  return data
}

export async function updateCampaign(id: string, input: Partial<CampaignInput>): Promise<Campaign> {
  const { data } = await api.patch<Campaign>(`/email-blasts/${encodeURIComponent(id)}`, input)
  return data
}

export async function setRecipients(id: string, leadIds: string[]): Promise<number> {
  const { data } = await api.post<{ total_recipients: number }>(`/email/campaigns/${encodeURIComponent(id)}/recipients`, {
    lead_ids: leadIds,
  })
  return data.total_recipients
}

export async function sendCampaign(id: string): Promise<void> {
  await api.post('/email/send', { campaign_id: id })
}

export async function retryCampaign(id: string): Promise<void> {
  await api.post('/email/send', { campaign_id: id, rerun: true })
}

export async function pauseCampaign(id: string): Promise<void> {
  await api.post(`/email/campaigns/${encodeURIComponent(id)}/pause`)
}

export async function resumeCampaign(id: string): Promise<void> {
  await api.post(`/email/campaigns/${encodeURIComponent(id)}/resume`)
}

export async function sendTestEmail(id: string): Promise<string> {
  const { data } = await api.post<{ sent_to: string }>(`/email/campaigns/${encodeURIComponent(id)}/test`)
  return data.sent_to
}

export async function deleteCampaign(id: string): Promise<void> {
  await api.delete(`/email-blasts/${encodeURIComponent(id)}`)
}

export function campaignProgress(campaign: Pick<Campaign, 'total_recipients' | 'total_sent' | 'total_failed'>): number {
  if (!campaign.total_recipients) return 0
  return Math.min(100, Math.round(((campaign.total_sent + campaign.total_failed) / campaign.total_recipients) * 100))
}

export function estimateSend(recipients: number, batchSize: number, delaySeconds: number): { batches: number; minutes: number } {
  const batches = Math.max(1, Math.ceil(recipients / Math.max(1, batchSize)))
  return { batches, minutes: Math.ceil(((batches - 1) * delaySeconds + recipients * 1.5) / 60) }
}
