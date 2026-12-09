import type { PostgrestError } from '@supabase/supabase-js'
import { supabase } from '../lib/supabase'
import { UserError } from '../lib/apiMessage'
import { PAGE_SIZE } from '../lib/paging'
import { useAuthStore } from '../store/auth'
import type { ContactShare, Person, SharedContact } from '../types'
import { countRecords, getRecord, listRecordPage, listRecords, RecordError } from './records'
import type { RecordPage } from './records'
import { listPeople } from './people'

export type ShareBox = 'received' | 'sent'

const SHARE_SELECT =
  '*,sender_user:users!contact_shares_sender_fkey(id,name,email),recipient_user:users!contact_shares_recipient_fkey(id,name,email)'

function me(): string {
  const id = useAuthStore.getState().user?.id
  if (!id) throw new UserError('Your session has expired. Please sign in again.')
  return id
}

function rpcError(error: PostgrestError): Error {
  if (error.code === 'P0001') return new UserError(error.message)
  if (error.code === '42501') return new UserError('Sign in again to continue.')
  return new RecordError(400, error.message || 'Something went wrong. Try again.')
}

export function listPendingShares(): Promise<ContactShare[]> {
  const id = me()
  return listRecords<ContactShare>('contact_shares', {
    select: SHARE_SELECT,
    sort: 'created',
    filter: (q) => q.eq('recipient', id).eq('status', 'pending'),
  })
}

export function countPendingShares(): Promise<number> {
  const id = me()
  return countRecords('contact_shares', (q) => q.eq('recipient', id).eq('status', 'pending'))
}

export function countSentShares(): Promise<number> {
  const id = me()
  return countRecords('contact_shares', (q) => q.eq('sender', id))
}

export function listShareHistory(box: ShareBox, page: number): Promise<RecordPage<ContactShare>> {
  const id = me()
  return listRecordPage<ContactShare>('contact_shares', {
    page,
    perPage: PAGE_SIZE,
    select: SHARE_SELECT,
    sort: '-created',
    filter: (q) => (box === 'received' ? q.eq('recipient', id).neq('status', 'pending') : q.eq('sender', id)),
  })
}

export function getShare(id: string): Promise<ContactShare> {
  return getRecord<ContactShare>('contact_shares', id, SHARE_SELECT)
}

export async function listSharedContacts(shareId: string, page: number): Promise<RecordPage<SharedContact>> {
  const from = (Math.max(page, 1) - 1) * PAGE_SIZE
  const { data, error, count } = await supabase
    .rpc('contact_share_contacts', { p_share: shareId }, { count: 'exact' })
    .order('seq')
    .range(from, from + PAGE_SIZE - 1)
  if (error) throw rpcError(error)
  const totalItems = count ?? 0
  return {
    items: (data ?? []) as SharedContact[],
    page,
    perPage: PAGE_SIZE,
    totalItems,
    totalPages: Math.max(1, Math.ceil(totalItems / PAGE_SIZE)),
  }
}

export async function countAlreadyYours(shareId: string): Promise<number> {
  const { error, count } = await supabase
    .rpc('contact_share_contacts', { p_share: shareId }, { count: 'exact', head: true })
    .eq('already_yours', true)
  if (error) throw rpcError(error)
  return count ?? 0
}

export async function listShareRecipients(): Promise<Person[]> {
  const id = me()
  return (await listPeople()).filter((person) => person.id !== id && person.is_active)
}

export async function shareContacts(recipientId: string, leadIds: string[], note: string): Promise<string> {
  const { data, error } = await supabase.rpc('share_contacts', {
    p_recipient: recipientId,
    p_lead_ids: leadIds,
    p_note: note.trim(),
  })
  if (error) throw rpcError(error)
  return data as string
}

export async function acceptShare(shareId: string): Promise<{ added: number; skipped: number }> {
  const { data, error } = await supabase.rpc('accept_contact_share', { p_share: shareId })
  if (error) throw rpcError(error)
  return data as { added: number; skipped: number }
}

export async function declineShare(shareId: string): Promise<void> {
  const { error } = await supabase.rpc('decline_contact_share', { p_share: shareId })
  if (error) throw rpcError(error)
}

export async function cancelShare(shareId: string): Promise<void> {
  const { error } = await supabase.rpc('cancel_contact_share', { p_share: shareId })
  if (error) throw rpcError(error)
}
