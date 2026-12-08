import api from './client'

export interface EmailList {
  id: string
  name: string
  description: string
  created_by: string
  created: string
  member_count: number
}

export interface ListMember {
  lead_id: string
  name: string
  email: string
  company: string
}

export interface ListMemberPage {
  items: ListMember[]
  page: number
  per_page: number
  total: number
}

export interface ListImportResult extends AddResult {
  new_leads: number
  /** CSV rows that were invalid or repeated. */
  skipped: number
}

export const listEmailLists = async (): Promise<EmailList[]> => (await api.get<EmailList[]>('/email-lists')).data

export const createEmailList = async (input: { name: string; description: string }): Promise<EmailList> =>
  (await api.post<EmailList>('/email-lists', input)).data

export const updateEmailList = async (id: string, input: { name: string; description: string }): Promise<EmailList> =>
  (await api.patch<EmailList>(`/email-lists/${id}`, input)).data

export const deleteEmailList = async (id: string): Promise<void> => {
  await api.delete(`/email-lists/${id}`)
}

export const listEmailListMembers = async (id: string, q: string, page: number): Promise<ListMemberPage> =>
  (await api.get<ListMemberPage>(`/email-lists/${id}/members`, { params: { q, page } })).data

export interface AddResult {
  added: number
  already_in_list: number
  /** Leads that cannot be emailed: no address, unsubscribed, or no longer there. */
  excluded: number
}

export interface LeadFilter {
  q: string
  status: string
  tag: string
  industry: string
  country: string
  category: string
  source: string
}

export const EMPTY_LEAD_FILTER: LeadFilter = { q: '', status: '', tag: '', industry: '', country: '', category: '', source: '' }

export interface BrowsedLead extends ListMember {
  industry: string
  country: string
  status: string
  in_list: boolean
  listable: boolean
}

export interface LeadBrowsePage {
  items: BrowsedLead[]
  page: number
  per_page: number
  total: number
  /** How many matches an "add all" would add: eligible and not already in the list. */
  addable: number
}

export interface LeadFilterOptions {
  statuses: string[]
  tags: string[]
  industries: string[]
  countries: string[]
  categories: string[]
  sources: string[]
}

export const browseLeads = async (listId: string, filter: LeadFilter, page: number): Promise<LeadBrowsePage> =>
  (await api.get<LeadBrowsePage>('/email-lists/leads', { params: { ...filter, list_id: listId, page } })).data

export const getLeadFilterOptions = async (): Promise<LeadFilterOptions> =>
  (await api.get<LeadFilterOptions>('/email-lists/lead-filters')).data

export const addLeadsToEmailList = async (id: string, leadIds: string[]): Promise<AddResult> =>
  (await api.post<AddResult>(`/email-lists/${id}/members`, { lead_ids: leadIds })).data

export const addFilteredLeadsToEmailList = async (id: string, filter: LeadFilter): Promise<AddResult> =>
  (await api.post<AddResult>(`/email-lists/${id}/members/by-filter`, filter)).data

export interface PasteResult extends AddResult {
  new_leads: number
  not_found: number
  not_found_sample: string[]
}

export const pasteEmailsIntoEmailList = async (id: string, text: string, createMissing: boolean): Promise<PasteResult> =>
  (await api.post<PasteResult>(`/email-lists/${id}/members/paste`, { text, create_missing: createMissing })).data

export const copyEmailListMembers = async (id: string, sourceListId: string): Promise<AddResult> =>
  (await api.post<AddResult>(`/email-lists/${id}/members/from-list`, { source_list_id: sourceListId })).data

export const removeEmailListMembers = async (id: string, target: { leadIds: string[] } | { all: true }): Promise<number> => {
  const body = 'all' in target ? { all: true } : { lead_ids: target.leadIds }
  return (await api.post<{ removed: number }>(`/email-lists/${id}/members/remove`, body)).data.removed
}

/** One line saying what a bulk addition did. */
export function describeAdd(r: AddResult & { new_leads?: number }): string {
  const parts = [`${r.added} added`]
  if (r.new_leads) parts.push(`${r.new_leads} new lead${r.new_leads === 1 ? '' : 's'}`)
  if (r.already_in_list) parts.push(`${r.already_in_list} already in the list`)
  if (r.excluded) parts.push(`${r.excluded} skipped (no email or unsubscribed)`)
  return parts.join(', ')
}

export const importCsvIntoEmailList = async (id: string, file: File): Promise<ListImportResult> => {
  const body = new FormData()
  body.append('file', file)
  return (await api.post<ListImportResult>(`/email-lists/${id}/import-csv`, body)).data
}

export const attachListToBlast = async (blastId: string, listId: string): Promise<{ added: number; skipped: number }> =>
  (await api.post(`/email/campaigns/${blastId}/attach-list`, { list_id: listId })).data
