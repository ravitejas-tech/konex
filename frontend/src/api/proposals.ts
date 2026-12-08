import axios, { type AxiosRequestConfig, type AxiosResponse } from 'axios'
import api from './client'
import { escapeFilterValue, listRecordPage } from './records'
import type { PocketBaseLead } from './leads'
import type {
  Proposal, ProposalActivity, ProposalListResponse, ProposalStatusDef,
} from '../types'

export type NativeProposal = Omit<Proposal, 'id' | 'lead_id' | 'deal_id' | 'sender_account_id' | 'template_id' | 'saved_attachments'> & {
  id: string
  lead_id?: string | null
  deal_id?: string | null
  sender_account_id?: string | null
  template_id?: string | null
  saved_attachments?: string[] | null
  attachments_available?: boolean
  thread_sync_available?: boolean
}
export type NativeProposalList = Omit<ProposalListResponse, 'items'> & { items: NativeProposal[] }
export type NativeProposalStatus = Omit<ProposalStatusDef, 'id'> & { id: string | number }
export type NativeProposalActivity = Omit<ProposalActivity, 'id'> & { id: string | number }

export const PROPOSAL_INTEGRATION_NOTICE =
  'PDF generation requires the configured Gotenberg renderer; PDF-backed email dispatch is not migrated yet. S3 attachments and stored version PDFs require S3 configuration; Gmail threads require connected sender credentials.'

export function proposalURL(path: string): string {
  if (!/^\/proposals(?:\/|$|\?)/.test(path)) throw new Error('Expected a proposal API path')
  return path.replace(/^\/proposals/, '/proposal-lifecycle')
}

export async function getProposalLead(id: string | number): Promise<PocketBaseLead> {
  const value = escapeFilterValue(String(id))
  const result = await listRecordPage<PocketBaseLead>('leads', {
    page: 1, perPage: 1, filter: `id = ${value}`,
  })
  if (!result.items[0]) throw new Error('The proposal lead no longer exists')
  return result.items[0]
}

function proposalError(error: unknown): never {
  if (axios.isAxiosError<{ message?: string; detail?: string }>(error) && error.response?.data) {
    error.response.data.detail ??= error.response.data.message
  }
  throw error
}

export function proposalErrorMessage(error: unknown): string {
  if (axios.isAxiosError<{ detail?: string; message?: string }>(error)) {
    return error.response?.data?.detail || error.response?.data?.message || error.message
  }
  return error instanceof Error ? error.message : 'Could not load proposals'
}

// Reuse the authenticated PocketBase client; never fall back to Python.
const proposalApi: Pick<typeof api, 'get' | 'post' | 'patch' | 'delete'> = {
  get: <T, R = AxiosResponse<T>, D = unknown>(path: string, config?: AxiosRequestConfig<D>) =>
    api.get<T, R, D>(proposalURL(path), config).catch(proposalError),
  post: <T, R = AxiosResponse<T>, D = unknown>(path: string, body?: D, config?: AxiosRequestConfig<D>) =>
    api.post<T, R, D>(proposalURL(path), body, config).catch(proposalError),
  patch: <T, R = AxiosResponse<T>, D = unknown>(path: string, body?: D, config?: AxiosRequestConfig<D>) =>
    api.patch<T, R, D>(proposalURL(path), body, config).catch(proposalError),
  delete: <T, R = AxiosResponse<T>, D = unknown>(path: string, config?: AxiosRequestConfig<D>) =>
    api.delete<T, R, D>(proposalURL(path), config).catch(proposalError),
}

export default proposalApi
