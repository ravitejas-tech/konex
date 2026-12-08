import api from './client'

export type SocialPlatform = 'linkedin' | 'facebook' | 'instagram' | 'x'

export interface CampaignSuggestions {
  summary: string
  refined_objective: string
  audiences: { name: string; description: string }[]
  platforms: { platform: SocialPlatform; audience: string; angle: string; formats: string[] }[]
  themes: { title: string; description: string }[]
  timeline: {
    period: string
    title: string
    stage: string
    description: string
    audience: string
    platforms: SocialPlatform[]
    goal: string
  }[]
  cadence: string
  kpis: string[]
}

export interface ChannelPlan {
  platform: SocialPlatform
  audience: string
  angle: string
  formats: string[]
}

/** Progress saved on the campaign record as the user moves through the workflow. */
export interface CampaignWorkflowState {
  suggestions?: CampaignSuggestions
  channels?: ChannelPlan[]
  calendar?: { entry_ids: string[]; post_count: number; created_at: string }
}

export async function suggestCampaignPlan(campaignId: string, feedback = ''): Promise<CampaignSuggestions> {
  const { data } = await api.post<CampaignSuggestions>('/campaigns/suggest', { campaign_id: campaignId, feedback })
  return data
}

export interface LearningDraft {
  title: string
  category: string
  content: string
}

export async function draftCampaignLearnings(campaignId: string, outcome: string): Promise<LearningDraft[]> {
  const { data } = await api.post<{ entries: LearningDraft[] }>('/campaigns/learnings/draft', { campaign_id: campaignId, outcome })
  return data.entries
}

export async function saveCampaignLearnings(campaignId: string, entries: LearningDraft[]): Promise<number> {
  const { data } = await api.post<{ saved: number }>('/campaigns/learnings/save', { campaign_id: campaignId, entries })
  return data.saved
}

export interface CalendarPostDraft {
  platform: SocialPlatform
  format: string
  copy: string
  visual_brief: string
  hashtags: string
}

export interface CalendarEntryDraft {
  title: string
  publish_date: string
  phase: string
  pillar: string
  description: string
  posts: CalendarPostDraft[]
}

export async function draftCampaignCalendar(campaignId: string, feedback = ''): Promise<CalendarEntryDraft[]> {
  const { data } = await api.post<{ entries: CalendarEntryDraft[] }>(
    '/campaigns/calendar/draft', { campaign_id: campaignId, feedback }, { timeout: 240_000 },
  )
  return data.entries
}

export async function saveCampaignCalendar(campaignId: string, entries: CalendarEntryDraft[]): Promise<{ entries: number; posts: number }> {
  const { data } = await api.post<{ entries: number; posts: number }>('/campaigns/calendar/save', { campaign_id: campaignId, entries })
  return data
}

export async function resetCampaignCalendar(campaignId: string): Promise<void> {
  await api.post('/campaigns/calendar/reset', { campaign_id: campaignId })
}
