import type { CampaignWorkflowState } from '../api/campaignAI'
// Shared TypeScript types for Scoutr

export type LeadStatus = 'new' | 'contacted' | 'replied' | 'interested' | 'converted' | 'unsubscribed'
export type EmailBlastStatus = 'draft' | 'sending' | 'completed' | 'failed'
export type CampaignStatus = 'planning' | 'active' | 'paused' | 'completed' | 'cancelled'
// System statuses drive workflow logic; teams can add custom ones, so a status
// is any slug string. SystemProposalStatus narrows the built-ins.
export type SystemProposalStatus = 'draft' | 'pending_approval' | 'approved' | 'sent' | 'signed' | 'rejected' | 'expired'
export type ProposalStatus = string

export interface ProposalStatusDef {
  id: number
  name: string
  slug: string
  is_system: boolean
  sort_order: number
}
export type InvoiceStatus = 'pending' | 'generated' | 'sent' | 'completed'
export type ProjectStatus = 'none' | 'kickoff'

export interface Lead {
  id: number
  name: string
  email: string
  company?: string
  phone?: string
  title?: string
  industry?: string
  city?: string
  state?: string
  country?: string
  linkedin_url?: string
  website?: string
  source?: string
  category?: string
  status: LeadStatus
  notes?: string
  created: string
  updated?: string
}
export interface ChatMessage {
  role: 'user' | 'assistant'
  content: string
}

export interface GenerateTemplateRequest {
  prompt: string
  lead_id?: number
  campaign_id?: number
  history?: ChatMessage[]
  current_subject?: string
  current_body?: string
}

export interface GenerateTemplateResponse {
  name: string
  subject: string
  body: string
  reply?: string
}
export interface LeadListResponse {
  items: Lead[]
  total: number
  page: number
  pages: number
}

export interface LeadFilterOptions {
  industries: string[]
  countries: string[]
  categories: string[]
  sources: string[]
}

export interface SenderAccount {
  id: number
  name: string
  email: string
  is_default: boolean
  created: string
}

export interface EmailBlast {
  id: number
  name: string
  subject: string
  body_html: string
  body_text?: string
  sender_name: string
  sender_email: string
  sender_account_id?: number
  batch_size?: number
  delay_between_batches?: number
  status: EmailBlastStatus
  total_recipients: number
  total_sent: number
  total_failed: number
  created_by?: string
  created: string
  sent_at?: string
}

export interface EmailBlastLead {
  id: number
  name: string
  email: string
  sent: boolean
  failed: boolean
  error_message?: string
  sent_at?: string
}

export interface Campaign {
  id: string | number
  name: string
  description?: string
  start_date?: string
  end_date?: string
  objective?: string
  purpose?: string
  expected_outputs?: string
  workflow?: CampaignWorkflowState
  status: CampaignStatus
  created_by?: string
  created: string
  updated?: string
}

export interface User {
  id: string | number
  username: string
  name: string
  email: string
  role: string
  is_active: boolean
  modules: string[]
}

export interface Role {
  id: number
  name: string
  label: string
  modules: string[]
  is_system: boolean
}

export interface ModuleDef {
  key: string
  label: string
}

export interface LeadImportRow {
  name: string
  email: string
  company?: string
  row_number: number
  valid: boolean
  error?: string
}

export interface LeadImportPreview {
  rows: LeadImportRow[]
  valid_count: number
  invalid_count: number
  duplicate_count: number
}

export interface LeadStats {
  total: number
  by_status: Partial<Record<LeadStatus, number>>
}

export interface LeadImportResult {
  imported: number
  updated: number
  skipped: number
  errors: number
  total: number
}

export type DomainCheckStatus = 'pass' | 'fail' | 'missing'

// ── Marketing Calendar ────────────────────────────────────────────────────────

// ContentFormat, ContentPillar, and Platform are now plain strings backed by
// the configurable DB tables (calendar_formats, calendar_pillars, calendar_platforms)
export type ContentFormat = string
export type ContentPillar = string
export type Platform = string

export type ContentStatus =
  | 'idea'
  | 'in_progress'
  | 'review'
  | 'scheduled'
  | 'published'
  | 'on_hold'
  | 'cancelled'

export interface CalendarConfigItem {
  id: string | number
  name: string
  slug: string
  is_active: boolean
  sort_order: number
}

export interface CalendarEntry {
  id: string | number
  title: string
  caption?: string
  description?: string
  publish_date?: string
  content_format: string
  status: ContentStatus
  content_pillar?: string
  platforms?: string[]
  execution_notes?: string
  reference_link?: string
  assigned_to?: string
  progress?: number
  campaign_id?: string | number
  campaign_name?: string
  ai_generated?: boolean
  tags?: string[]
  created_by?: string
  created: string
  updated?: string
}

export interface Domain {
  id: string | number
  domain: string
  dkim_selector: string
  spf_status?: DomainCheckStatus
  spf_record?: string
  dkim_status?: DomainCheckStatus
  dmarc_status?: DomainCheckStatus
  dmarc_record?: string
  is_blacklisted?: boolean
  blacklists_found?: string
  health_score?: number
  last_checked_at?: string
  created: string
}

export interface EmailTemplate {
  id: number
  name: string
  subject: string
  body_html: string
  body_text?: string
  category?: string
  is_system: boolean
  created_by: string
  created: string
  updated?: string
}

// ── Proposals ─────────────────────────────────────────────────────────────────

export interface Proposal {
  id: string
  lead_id?: string
  /** Pipeline deal the proposal belongs to */
  deal_id?: string
  lead_name: string
  lead_email: string
  sender_account_id?: string
  sender_name: string
  sender_email: string
  cc_emails?: string
  bcc_emails?: string
  template_id?: string
  subject: string
  body_html: string
  body_text?: string
  pdf_data_json?: string
  signature_url?: string
  stamp_url?: string
  approver_username?: string
  approved_at?: string
  rejection_reason?: string
  deadline?: string
  reminder_date?: string
  reminder_sent: boolean
  status: ProposalStatus
  status_label?: string
  assigned_accounts_user?: string
  invoice_status: InvoiceStatus
  project_manager?: string
  project_status: ProjectStatus
  created_by: string
  created: string
  updated?: string
  sent_at?: string
  gmail_thread_id?: string
  created_by_name?: string
  approver_name?: string
  assigned_accounts_user_name?: string
  project_manager_name?: string
  saved_attachments?: string[]
  /** 'system_created' = sent via Scoutr; 'manually_added' = uploaded manually */
  proposal_type?: string
  /** Unique `THB/NNN`, shared by every version */
  proposal_number?: string
  /** Version being drafted or last sent (v2+ are revisions in the same email thread) */
  current_version: number
  /** Number of versions emailed to the client */
  version_count: number
  /** Once true the current version's PDF is locked — start a revision to change it */
  current_version_sent: boolean
  revision_note?: string
  revision_changes: string[]
}

export interface ProposalVersion {
  version_number: number
  subject: string
  body_html: string
  change_note?: string
  changes: string[]
  pdf_filename?: string
  attachment_names: string[]
  approver_username?: string
  approver_name?: string
  approved_at?: string
  sent_by?: string
  sent_by_name?: string
  sent_at?: string
  created?: string
}

export interface ThreadAttachment {
  filename: string
  attachment_id: string
  mime_type: string
  size: number
}

export interface ThreadMessage {
  gmail_id: string
  sender: string
  to: string
  cc: string
  subject: string
  date: string
  body_html: string
  body_text: string
  is_outbound: boolean
  attachments: ThreadAttachment[]
}

export interface ProposalListResponse {
  items: Proposal[]
  total: number
  page: number
  pages: number
}

export type ProposalActivityType =
  | 'created'
  | 'approval_requested'
  | 'approved'
  | 'approval_rejected'
  | 'proposal_sent'
  | 'follow_up_email'
  | 'client_response'
  | 'status_change'
  | 'schedule_updated'
  | 'handover'
  | 'invoice_update'
  | 'project_assigned'
  | 'reminder_fired'
  | 'revision_started'
  | 'revision_discarded'

export interface ProposalActivity {
  id: number
  type: ProposalActivityType
  actor?: string
  actor_name?: string
  description?: string
  email_html?: string
  old_value?: string
  new_value?: string
  created: string
}

export interface Assignee {
  username: string
  name: string
  email: string
}

export interface Notification {
  id: number
  title: string
  message: string
  link?: string
  is_read: boolean
  created: string
}

export interface NotificationList {
  items: Notification[]
  unread_count: number
}

// ── VPI Scoring ───────────────────────────────────────────────────────────────

export interface VPIOption {
  id: string
  question_id: string
  question: string
  label: string
  score_value: number
  sort_order: number
}

export interface VPIQuestion {
  id: string
  category_id: string
  category: string
  text: string
  sort_order: number
  is_active: boolean
  options: VPIOption[]
}

export interface VPICategory {
  id: string
  name: string
  description?: string
  max_score: number
  sort_order: number
  is_active: boolean
  questions: VPIQuestion[]
}

export interface VPICategorySimple {
  id: string
  name: string
  description?: string
  max_score: number
  sort_order: number
  is_active: boolean
}

export interface VPICategoryScore {
  category_id: string
  category_name: string
  max_score: number
  obtained_score: number
}

export interface VPIEvaluationResult {
  total_score: number
  label: 'Very Low' | 'Low' | 'Moderate' | 'High' | 'Excellent'
  category_scores: VPICategoryScore[]
}

export interface VPIAnswerIn {
  question_id: string
  option_id: string
}

export interface VPIEvaluationRequest {
  answers: VPIAnswerIn[]
}

export type ContactRequestStatus = 'NEW' | 'IN_PROGRESS' | 'CLOSED'

export interface ContactRequest {
  id: string | number
  storeBrandName: string
  fullName: string
  workEmail: string
  message?: string
  status: ContactRequestStatus
  createdAt: string
  updatedAt: string
}

export * from './thob_proposal'
