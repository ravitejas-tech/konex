import api from './client'
import type { SenderAccount } from '../types'

export type PocketBaseSenderAccount = Omit<SenderAccount, 'id'> & { id: string }

export async function listSenders(): Promise<PocketBaseSenderAccount[]> {
  const { data } = await api.get<PocketBaseSenderAccount[]>('/senders')
  return data
}

export async function updateSender(
  id: string,
  data: Partial<Pick<PocketBaseSenderAccount, 'name' | 'is_default'>>,
): Promise<PocketBaseSenderAccount> {
  const { data: sender } = await api.patch<PocketBaseSenderAccount>(`/senders/${encodeURIComponent(id)}`, data)
  return sender
}

export async function deleteSender(id: string): Promise<void> {
  await api.delete(`/senders/${encodeURIComponent(id)}`)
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
