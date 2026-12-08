import { integer, isPlainObject, list, nullable, struct, text } from './decode.ts'
import { type CampaignSuggestions, decodeCampaignSuggestions } from './suggestions.ts'

export const PLATFORM_LABELS: Record<string, string> = { linkedin: 'LinkedIn', facebook: 'Facebook', instagram: 'Instagram', x: 'X' }

export interface CampaignChannel {
  platform: string
  audience: string
  angle: string
  formats: string[]
}

export interface CalendarState {
  entry_ids: string[]
  post_count: number
  created_at: string
}

// Progress saved on marketing_campaigns.workflow as the user moves through the campaign workflow.
export interface CampaignWorkflowState {
  suggestions: CampaignSuggestions | null
  channels: CampaignChannel[]
  calendar: CalendarState | null
}

export const decodeChannel = struct<CampaignChannel>({ platform: text, audience: text, angle: text, formats: list(text) })

const decodeWorkflowState = struct<CampaignWorkflowState>({
  suggestions: nullable(decodeCampaignSuggestions),
  channels: list(decodeChannel),
  calendar: nullable(struct<CalendarState>({ entry_ids: list(text), post_count: integer, created_at: text })),
})

const EMPTY_STATE: CampaignWorkflowState = { suggestions: null, channels: [], calendar: null }

// A workflow value that does not match the expected shape counts as no progress at all.
export function parseWorkflowState(value: unknown): CampaignWorkflowState {
  try {
    return decodeWorkflowState(value)
  } catch {
    return { ...EMPTY_STATE }
  }
}

export function workflowObject(value: unknown): Record<string, unknown> {
  return isPlainObject(value) ? { ...value } : {}
}
