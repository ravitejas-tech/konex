import { pbDate } from '../format.ts'

export interface SenderRow {
  id: string
  name: string
  email: string
  is_default: boolean
  created: Date | string
}

export function senderPublicOutput(row: SenderRow) {
  return { id: row.id, name: row.name, email: row.email, is_default: row.is_default, created: pbDate(row.created) }
}
