import api from './client'
import { deleteRecord, listRecords, updateRecord } from './records'
import type { SenderAccount } from '../types'

export type PocketBaseSenderAccount = Omit<SenderAccount, 'id'> & { id: string }

export function listSenders(): Promise<PocketBaseSenderAccount[]> {
  return listRecords<PocketBaseSenderAccount>('sender_accounts', { sort: 'created' })
}

export function updateSender(
  id: string,
  data: Partial<Pick<PocketBaseSenderAccount, 'name' | 'is_default'>>,
): Promise<PocketBaseSenderAccount> {
  return updateRecord<PocketBaseSenderAccount>('sender_accounts', id, data)
}

export function deleteSender(id: string): Promise<void> {
  return deleteRecord('sender_accounts', id)
}

export async function startGmailConnection(
  name: string,
  isDefault: boolean,
  senderId?: string,
): Promise<string> {
  const { data } = await api.get<{ url: string }>('/senders/gmail/connect', {
    params: {
      name,
      is_default: isDefault,
      sender_id: senderId,
    },
  })
  return data.url
}

export async function testSenderConnection(id: string): Promise<void> {
  await api.post(`/senders/${encodeURIComponent(id)}/test`)
}
