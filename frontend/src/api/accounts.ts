import api from './client'
import type { EmailAccount } from '../types'

export async function listEmailAccounts(): Promise<EmailAccount[]> {
  const { data } = await api.get<EmailAccount[]>('/senders')
  return data.map((account) => ({ ...account, needs_reconnect: Boolean(account.needs_reconnect) }))
}

export async function updateEmailAccount(id: string, body: Partial<Pick<EmailAccount, 'name' | 'is_default'>>): Promise<EmailAccount> {
  const { data } = await api.patch<EmailAccount>(`/senders/${encodeURIComponent(id)}`, body)
  return data
}

export async function deleteEmailAccount(id: string): Promise<void> {
  await api.delete(`/senders/${encodeURIComponent(id)}`)
}

export async function gmailConnectUrl({ name, isDefault, accountId }: { name: string; isDefault: boolean; accountId?: string }): Promise<string> {
  const { data } = await api.get<{ url: string }>('/senders/gmail/connect', {
    params: { name, is_default: isDefault, sender_id: accountId },
  })
  return data.url
}

export async function testEmailAccount(id: string): Promise<void> {
  await api.post(`/senders/${encodeURIComponent(id)}/test`)
}

export const GMAIL_ERRORS: Record<string, string> = {
  oauth_denied: 'Google sign-in was cancelled.',
  missing_params: 'Google sent back an incomplete answer. Try again.',
  invalid_state: 'That sign-in link expired. Try connecting again.',
  token_exchange_failed: "Google didn't accept the sign-in. Try again.",
  profile_failed: "Couldn't read the Gmail address. Try again.",
  sender_not_found: 'That email account no longer exists.',
  no_refresh_token: 'Google gave no lasting access. Remove Konex from your Google account permissions, then connect again.',
}
