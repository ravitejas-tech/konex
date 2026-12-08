import { countRecords, listRecordPage, listRecords, updateRecord } from './records'

export interface PocketBaseNotification {
  id: string
  title: string
  message: string
  link?: string
  is_read: boolean
  created: string
}

export interface PocketBaseNotificationList {
  items: PocketBaseNotification[]
  unread_count: number
}

export async function listNotifications(username: string): Promise<PocketBaseNotificationList> {
  const [recent, unreadCount] = await Promise.all([
    listRecordPage<PocketBaseNotification>('notifications', {
      page: 1,
      perPage: 50,
      sort: '-created',
    }),
    countRecords('notifications', (q) => q.eq('user', username).eq('is_read', false)),
  ])
  return { items: recent.items, unread_count: unreadCount }
}

export function markNotificationRead(id: string): Promise<PocketBaseNotification> {
  return updateRecord<PocketBaseNotification>('notifications', id, { is_read: true })
}

export async function markAllNotificationsRead(username: string): Promise<void> {
  const unread = await listRecords<Pick<PocketBaseNotification, 'id'>>('notifications', {
    select: 'id',
    filter: (q) => q.eq('user', username).eq('is_read', false),
  })
  const failures: string[] = []
  await Promise.all(unread.map(async ({ id }) => {
    try {
      await updateRecord('notifications', id, { is_read: true })
    } catch (error) {
      failures.push(error instanceof Error ? error.message : String(error))
    }
  }))
  if (failures.length) {
    throw new Error(`Could not mark ${failures.length} notification(s) as read: ${failures[0]}`)
  }
}
