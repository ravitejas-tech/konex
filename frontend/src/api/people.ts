import api from './client'
import type { Person } from '../types'
import { listRecords } from './records'

export function listPeople(): Promise<Person[]> {
  return listRecords<Person>('users', { select: 'id,name,email,is_active,created', sort: 'name' })
}

export interface PersonInput {
  name: string
  email: string
  password: string
}

export async function addPerson(input: PersonInput): Promise<Person> {
  const { data } = await api.post<Person>('/users', input)
  return data
}

export async function updatePerson(id: string, body: Partial<PersonInput & { is_active: boolean }>): Promise<Person> {
  const { data } = await api.patch<Person>(`/users/${encodeURIComponent(id)}`, body)
  return data
}

export async function removePerson(id: string): Promise<void> {
  await api.delete(`/users/${encodeURIComponent(id)}`)
}
