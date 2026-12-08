import { createRecord, deleteRecord, escapeFilterValue, listRecords, updateRecord } from './records'
import type { ModuleDef, Role, User } from '../types'

export type PocketBaseRole = Omit<Role, 'id'> & { id: string }
export type PocketBaseUser = Omit<User, 'id' | 'modules'> & { id: string }
type UserWritePayload = Omit<PocketBaseUser, 'id'>

export const AVAILABLE_MODULES: ModuleDef[] = [
  { key: 'dashboard', label: 'Dashboard' },
  { key: 'contact_requests', label: 'Contact Requests' },
  { key: 'leads', label: 'Leads' },
  { key: 'campaigns', label: 'Campaigns' },
  { key: 'email_blasts', label: 'Email Blasts' },
  { key: 'email_templates', label: 'Email Templates' },
  { key: 'proposals', label: 'Proposals' },
  { key: 'proposal_approval', label: 'Proposal Approval' },
  { key: 'pipeline', label: 'Pipeline' },
  { key: 'senders', label: 'Senders' },
  { key: 'domains', label: 'Domain Reputation' },
  { key: 'calendar', label: 'Calendar' },
  { key: 'analytics', label: 'Analytics' },
  { key: 'users', label: 'User Management' },
  { key: 'deals', label: 'Deals' },
]

export function listRoles(): Promise<PocketBaseRole[]> {
  return listRecords<PocketBaseRole>('roles', { sort: 'name' })
}

export async function listUsers(): Promise<PocketBaseUser[]> {
  return listRecords<PocketBaseUser>('users', { sort: 'username' })
}

export async function createUser(
  body: UserWritePayload & { password: string; created?: string },
): Promise<PocketBaseUser> {
  return createRecord<PocketBaseUser>('users', {
    ...body,
    passwordConfirm: body.password,
  })
}

export async function updateUser(
  id: string | number,
  body: Partial<UserWritePayload> & { password?: string },
): Promise<PocketBaseUser> {
  const payload: Record<string, unknown> = { ...body }
  if (body.password) payload.passwordConfirm = body.password
  return updateRecord<PocketBaseUser>('users', id, payload)
}

export function removeUser(id: string | number): Promise<void> {
  return deleteRecord('users', id)
}

export function createRole(body: Omit<PocketBaseRole, 'id'>): Promise<PocketBaseRole> {
  return createRecord<PocketBaseRole>('roles', body)
}

export function updateRole(
  id: string | number,
  body: Partial<PocketBaseRole>,
): Promise<PocketBaseRole> {
  return updateRecord<PocketBaseRole>('roles', id, body)
}

export async function removeRole(id: string | number): Promise<void> {
  const role = (await listRoles()).find((item) => item.id === String(id))
  if (role?.is_system) throw new Error('System roles cannot be deleted')
  if (role) {
    const users = await listRecords<PocketBaseUser>('users', {
      filter: `role = ${escapeFilterValue(role.id)}`,
      fields: 'id',
    })
    if (users.length) throw new Error('Reassign users before deleting this role')
  }
  await deleteRecord('roles', id)
}
