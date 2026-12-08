import api from './client'
import { listRecords } from './records'

export type AnalyticsPlatform = 'instagram' | 'youtube'
export type AnalyticsMetrics = Partial<Record<'views' | 'likes' | 'comments' | 'reach' | 'saves' | 'shares', number>>

export interface AnalyticsPost {
  id: string
  platform: AnalyticsPlatform
  external_id: string
  content_type: 'image' | 'carousel' | 'video' | 'reel' | 'short'
  title: string
  caption: string
  permalink: string
  thumbnail_url: string
  posted_at: string
  metrics: AnalyticsMetrics | null
  synced_at: string
}

export interface AnalyticsPlatformStatus {
  platform: AnalyticsPlatform
  configured: boolean
  connected: boolean
  account_name: string
  /** Empty string when the platform has never synced. */
  last_synced_at: string
  last_sync_error: string
  reconnect_required: boolean
}

export interface AnalyticsStatus {
  running: boolean
  platforms: AnalyticsPlatformStatus[]
}

export function listAnalyticsPosts(): Promise<AnalyticsPost[]> {
  return listRecords<AnalyticsPost>('analytics_posts', { sort: '-posted_at' })
}

export async function getAnalyticsStatus(): Promise<AnalyticsStatus> {
  const { data } = await api.get<AnalyticsStatus>('/analytics/status')
  return data
}

export async function startAnalyticsSync(): Promise<void> {
  await api.post('/analytics/sync')
}

export async function getAnalyticsConnectUrl(platform: AnalyticsPlatform): Promise<string> {
  const { data } = await api.get<{ url: string }>(`/analytics/${platform}/connect`)
  return data.url
}
