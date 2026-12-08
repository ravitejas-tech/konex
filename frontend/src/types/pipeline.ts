export type PipelineHealth = 'green' | 'yellow' | 'red';
export type PipelinePriority = 'low' | 'medium' | 'high';
export type PipelineActivityType =
  | 'created'
  | 'stage_moved'
  | 'note_added'
  | 'task_added'
  | 'task_done'
  | 'field_updated'
  | 'closed_won'
  | 'closed_lost'
  // Emails synced from Explee, dated when they were sent or received
  | 'email_sent'
  | 'email_received';

export interface PipelineStage {
  id: string;
  record_id?: string;
  name: string;
  slug: string;
  sort_order: number;
  is_system: boolean;
  win_probability: number;
  color?: string;
}

/** Latest proposal linked to a deal — enough for the card chip and the Edit Deal panel. */
export interface DealProposalSummary {
  id: string;
  proposal_number?: string | null;
  /** 'system_created' = sent via Scoutr; 'manually_added' = sent outside Scoutr */
  proposal_type: string;
  status: string;
  sent_at?: string;
  version_count: number;
  /** Version being drafted or last sent */
  current_version: number;
  status_label: string;
  saved_attachments: string[];
  /** Total payable per pricing table of the version the client received; null when absent */
  one_time_total?: number | null;
  subscription_total?: number | null;
}

export interface PipelineItem {
  id: string;
  record_id?: string;
  title: string;
  company?: string;
  lead_id?: string;
  contact_name?: string;
  contact_email?: string;
  contact_phone?: string;
  stage: string;
  amount?: number;
  currency: string;
  mrr?: number;
  win_probability?: number;
  source?: string;
  health: PipelineHealth;
  priority: PipelinePriority;
  tags?: string;
  expected_close_date?: string;
  closed_at?: string;
  loss_reason?: string;
  loss_notes?: string;
  owner: string;
  next_task_title?: string | null;
  next_task_due?: string | null;
  created_by: string;
  created: string;
  updated?: string;
  
  // Extended Fields
  industry?: string;
  client_type?: string;
  competitors?: string;
  deployment_target?: string;
  project_start_date?: string;
  subscription_start_date?: string;
  subscription_end_date?: string;

  // Address
  address?: string;
  address2?: string;
  city?: string;
  state?: string;
  postal_code?: string;
  country?: string;

  proposal?: DealProposalSummary | null;
}

export interface PipelineTask {
  id: string;
  record_id?: string;
  deal_id: string;
  title: string;
  due_date?: string;
  is_done: boolean;
  assigned_to?: string;
  created_by: string;
  created: string;
}

export interface PipelineActivity {
  id: string;
  record_id?: string;
  deal_id: string;
  type: PipelineActivityType;
  actor?: string;
  description?: string;
  old_value?: string;
  new_value?: string;
  created: string;
}

export interface PipelineListResponse {
  items: PipelineItem[];
  total: number;
  by_stage: Record<string, { count: number; total_value: number }>;
}
