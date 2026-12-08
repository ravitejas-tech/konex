import api from './client'
import type { User } from '../types'

interface PocketBaseUserRecord {
  id: string
  username: string
  name: string
  email: string
  role: string
  is_active: boolean
  expand?: { role?: { name: string; modules: string[] } }
}

interface PocketBaseAuthResponse {
  token: string
  record: PocketBaseUserRecord
}

function toUser(record: PocketBaseUserRecord): User {
  const role = record.expand?.role
  if (!role) throw new Error('Could not load your assigned role. Please contact an administrator.')
  return {
    id: record.id,
    username: record.username,
    name: record.name,
    email: record.email,
    role: role.name,
    is_active: record.is_active,
    modules: role.modules,
  }
}

export async function authenticateUser(
  username: string,
  password: string,
): Promise<{ token: string; user: User }> {
  const response = await api.post<PocketBaseAuthResponse>('/collections/users/auth-with-password', {
    identity: username,
    password,
  }, { params: { expand: 'role' } })
  return {
    token: response.data.token,
    user: toUser(response.data.record),
  }
}

export async function refreshAuthenticatedUser(
  token: string,
): Promise<{ token: string; user: User }> {
  const response = await api.post<PocketBaseAuthResponse>(
    '/collections/users/auth-refresh',
    {},
    { headers: { Authorization: token }, params: { expand: 'role' } },
  )
  return {
    token: response.data.token,
    user: toUser(response.data.record),
  }
}
