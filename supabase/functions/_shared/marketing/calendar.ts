import type { LLMMessage } from '../llm.ts'
import { list, struct, text } from './decode.ts'
import { businessKnowledgeBlock, CAMPAIGN_SKILL_HINT, companyReference } from './prompts.ts'
import { byteLength, indentJSON, sliceJSONObject, sortedKeys, truncateBytes } from './text.ts'
import type { CampaignChannel, CampaignWorkflowState } from './workflow.ts'

export const MAX_CALENDAR_ENTRIES = 20

// The company's rules for one platform post, shared by calendar drafting and single-post
// regeneration so both write the same way.
export const POST_WRITING_RULES = `POSTS:
- "copy" is the final post text, ready to publish, in the company's voice. LinkedIn 80-250 words; Facebook conversational and short; Instagram a short caption; X under 280 characters; a thread is its posts separated by a blank line.
- "visual_brief" says what image, render or video accompanies it, in one or two sentences.
- "hashtags": space-separated, LinkedIn 0-3, Instagram up to 5, X 0-2, Facebook 0-2.
- Close with the primary call to action from the knowledge on posts meant to convert.`

export interface CalendarPostDraft {
  platform: string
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

export const decodeCalendarEntry = struct<CalendarEntryDraft>({
  title: text,
  publish_date: text,
  phase: text,
  pillar: text,
  description: text,
  posts: list(struct<CalendarPostDraft>({ platform: text, format: text, copy: text, visual_brief: text, hashtags: text })),
})

export interface CampaignDates {
  start_date: string
  end_date: string
}

const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/

// Parses a strict YYYY-MM-DD calendar date to its UTC midnight, or null.
export function parseDateOnly(value: string): number | null {
  const match = DATE_ONLY.exec(value)
  if (!match) return null
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])]
  const date = new Date(Date.UTC(year, month - 1, day))
  date.setUTCFullYear(year)
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null
  return date.getTime()
}

export function campaignDateRange(campaign: CampaignDates): { start: number; end: number } | null {
  const start = parseDateOnly(campaign.start_date)
  const end = parseDateOnly(campaign.end_date)
  return start !== null && end !== null && end >= start ? { start, end } : null
}

// About one entry every four days of the campaign, between 4 and 12; 8 when the dates are unknown.
export function calendarTarget(campaign: CampaignDates): number {
  const range = campaignDateRange(campaign)
  if (!range) return 8
  const days = Math.trunc((range.end - range.start) / 86_400_000)
  return Math.min(Math.max(Math.trunc(days / 4), 4), 12)
}

export function calendarDraftMessages(
  brief: Record<string, string>,
  workflow: CampaignWorkflowState,
  feedback: string,
  target: number,
  knowledge: string,
  useSkill: boolean,
): LLMMessage[] {
  let system = `You are the campaign manager for ${companyReference(knowledge !== '' || useSkill)}. Turn an approved campaign plan into a content calendar with ready-to-review posts for each platform.

Every post must support the company's own sales and marketing and follow the company's style from the BUSINESS KNOWLEDGE: its voice and tone, positioning and calls to action. Use only services, claims and clients stated there; never invent prices, statistics or results; never present anything marked coming soon or planned as available. The industries the company sells to are its customers, not its products.

CALENDAR:
- About ${target} entries. Each entry is one topic or moment, placed on a real date inside the campaign dates, spread across the timeline phases in order (capture demand first, then convert).
- Each entry has one post per relevant platform, only from the approved channels, using only that channel's approved formats. The posts of an entry share the topic but are reshaped for each platform's audience and culture; never paste the same text everywhere. Skip a platform when the topic does not fit it.
- "pillar" is one of the campaign's content themes.

${POST_WRITING_RULES}

Output ONLY a valid JSON object, without markdown or code fences:
{"entries":[{"title":"short topic title","publish_date":"YYYY-MM-DD","phase":"timeline phase title","pillar":"content theme title","description":"what this entry is about and why","posts":[{"platform":"linkedin|facebook|instagram|x","format":"one approved format","copy":"...","visual_brief":"...","hashtags":"..."}]}]}`
  system += businessKnowledgeBlock(knowledge)
  if (useSkill) system += CAMPAIGN_SKILL_HINT
  const plan: Record<string, unknown> = { brief: sortedKeys(brief), channels: workflow.channels }
  if (workflow.suggestions) {
    plan.timeline = workflow.suggestions.timeline
    plan.themes = workflow.suggestions.themes
    plan.cadence = workflow.suggestions.cadence
  }
  let user = `Approved campaign plan:\n${indentJSON(sortedKeys(plan))}`
  if (feedback.trim() !== '') user += `\n\nThe user asked for changes to the previous draft: ${feedback.trim()}`
  return [{ role: 'system', content: system }, { role: 'user', content: user }]
}

// Drops anything outside the approved plan: unknown platforms, formats a channel did not approve,
// dates outside the campaign, and empty entries or posts.
export function cleanCalendarEntries(
  entries: CalendarEntryDraft[],
  channels: CampaignChannel[],
  campaign: CampaignDates,
): CalendarEntryDraft[] {
  const allowed = new Map(channels.map((channel) => [channel.platform, channel]))
  const range = campaignDateRange(campaign)
  const cleaned: CalendarEntryDraft[] = []
  for (const draft of entries) {
    const title = draft.title.trim()
    const publishDate = draft.publish_date.trim()
    const date = parseDateOnly(publishDate)
    if (title === '' || date === null || (range && (date < range.start || date > range.end))) continue
    const posts: CalendarPostDraft[] = []
    const seen = new Set<string>()
    for (const post of draft.posts) {
      const platform = post.platform.trim().toLowerCase()
      const channel = allowed.get(platform)
      const copy = post.copy.trim()
      if (!channel || copy === '' || seen.has(platform) || byteLength(copy) > 20_000) continue
      let format = post.format.trim().toLowerCase()
      if (!channel.formats.includes(format) && channel.formats.length > 0) format = channel.formats[0]
      if (format === '') format = 'post'
      seen.add(platform)
      posts.push({
        platform,
        format,
        copy,
        visual_brief: truncateBytes(post.visual_brief.trim(), 5_000),
        hashtags: truncateBytes(post.hashtags.trim(), 1_000),
      })
    }
    if (posts.length === 0) continue
    cleaned.push({
      title,
      publish_date: publishDate,
      phase: draft.phase.trim(),
      pillar: draft.pillar.trim(),
      description: draft.description.trim(),
      posts,
    })
    if (cleaned.length === MAX_CALENDAR_ENTRIES) break
  }
  return cleaned
}

export function parseCalendarEntries(content: string, channels: CampaignChannel[], campaign: CampaignDates): CalendarEntryDraft[] {
  let entries: CalendarEntryDraft[]
  try {
    entries = struct<{ entries: CalendarEntryDraft[] }>({ entries: list(decodeCalendarEntry) })(JSON.parse(sliceJSONObject(content))).entries
  } catch {
    throw new Error('AI returned an empty, truncated, or invalid calendar response')
  }
  const cleaned = cleanCalendarEntries(entries, channels, campaign)
  if (cleaned.length === 0) throw new Error('AI returned no usable calendar entries')
  return cleaned
}

export function slugify(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '')
}
