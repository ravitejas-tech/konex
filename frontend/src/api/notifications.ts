import { escapeFilterValue, listRecordPage, updateRecord } from './records'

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
  const [recent, unread] = await Promise.all([
    listRecordPage<PocketBaseNotification>('notifications', {
      page: 1,
      perPage: 50,
      sort: '-created',
    }),
    listRecordPage<PocketBaseNotification>('notifications', {
      page: 1,
      perPage: 1,
      filter: `user = ${escapeFilterValue(username)} && is_read = false`,
      fields: 'id',
    }),
  ])
  return { items: recent.items, unread_count: unread.totalItems }
}

export function markNotificationRead(id: string): Promise<PocketBaseNotification> {
  return updateRecord<PocketBaseNotification>('notifications', id, { is_read: true })
}

export async function markAllNotificationsRead(username: string): Promise<void> {
  const filter = `user = ${escapeFilterValue(username)} && is_read = false`
  let page = 1
  let totalPages = 1
  const ids: string[] = []

  do {
    const result = await listRecordPage<Pick<PocketBaseNotification, 'id'>>('notifications', {
      page,
      perPage: 500,
      filter,
      fields: 'id',
    })
    ids.push(...result.items.map((item) => item.id))
    totalPages = result.totalPages
    page += 1
  } while (page <= totalPages)

  const failures: string[] = []
  await Promise.all(ids.map(async (id) => {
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
