export interface User {
  id: string
  username: string
  name: string
  email: string
  is_active: boolean
}

export interface Contact {
  id: string
  name: string
  email: string
  phone: string
  company: string
  created: string
  updated: string
}

export interface Template {
  id: string
  name: string
  subject: string
  body_html: string
  body_text: string
  created_by: string
  created: string
  updated: string
}

export type CampaignStatus = 'draft' | 'sending' | 'paused' | 'completed' | 'failed'

export interface Campaign {
  id: string
  name: string
  subject: string
  body_html: string
  body_text: string
  sender_name: string
  sender_email: string
  sender_account: string | null
  status: CampaignStatus
  total_recipients: number
  total_sent: number
  total_failed: number
  batch_size: number
  delay_between_batches: number
  created_by: string
  sent_at: string
  error_message: string
  status_changed_at?: string | null
  created: string
}

export interface CampaignRecipient {
  id: string
  campaign: string
  lead: string | null
  name: string
  email: string
  sent: boolean
  failed: boolean
  error_message: string
  sent_at: string
  failed_at?: string | null
}

export interface EmailAccount {
  id: string
  name: string
  email: string
  is_default: boolean
  needs_reconnect: boolean
  created: string
}

export interface Person {
  id: string
  name: string
  email: string
  is_active: boolean
  created: string
}

export type OverviewPeriod = 'week' | 'month' | 'all'

export type AttentionItem =
  | { kind: 'reconnect'; sender_id: string; email: string }
  | { kind: 'failed_campaign'; id: string; name: string }

export interface OverviewStats {
  period: OverviewPeriod
  emails_sent: number
  emails_failed: number
  delivery_rate: number | null
  emails_sent_previous: number | null
  contacts_total: number
  contacts_new_week: number
  campaigns_total: number
  campaigns_sending: number
  series: { start: string; sent: number }[]
  attention: AttentionItem[]
}
