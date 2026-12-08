import api from './client'
import type { LearningDraft } from './campaignAI'
import type { GenerateTemplateRequest, GenerateTemplateResponse } from '../types'

export type PocketBaseGenerateTemplateRequest = Omit<GenerateTemplateRequest, 'lead_id' | 'campaign_id'> & {
  lead_id?: string
  campaign_id?: string
}

export async function generateAITemplate(
  payload: PocketBaseGenerateTemplateRequest,
): Promise<GenerateTemplateResponse> {
  const { data } = await api.post<GenerateTemplateResponse>('/email-templates/generate', payload)
  return data
}

export async function draftTemplateLearnings(templateId: string, outcome: string): Promise<LearningDraft[]> {
  const { data } = await api.post<{ entries: LearningDraft[] }>('/email-templates/learnings/draft', { template_id: templateId, outcome })
  return data.entries
}

export async function saveTemplateLearnings(templateId: string, entries: LearningDraft[]): Promise<number> {
  const { data } = await api.post<{ saved: number }>('/email-templates/learnings/save', { template_id: templateId, entries })
  return data.saved
}
