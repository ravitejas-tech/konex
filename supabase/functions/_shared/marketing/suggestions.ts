import type { LLMMessage } from '../llm.ts'
import { list, struct, text } from './decode.ts'
import { businessKnowledgeBlock, CAMPAIGN_SKILL_NAME, companyReference } from './prompts.ts'
import { indentJSON, sliceJSONObject, sortedKeys } from './text.ts'

export interface SuggestedAudience {
  name: string
  description: string
}

export interface SuggestedPlatform {
  platform: string
  audience: string
  angle: string
  formats: string[]
}

export interface SuggestedTheme {
  title: string
  description: string
}

export interface TimelinePhase {
  period: string
  title: string
  stage: string
  description: string
  audience: string
  platforms: string[]
  goal: string
}

export interface CampaignSuggestions {
  summary: string
  refined_objective: string
  audiences: SuggestedAudience[]
  platforms: SuggestedPlatform[]
  themes: SuggestedTheme[]
  timeline: TimelinePhase[]
  cadence: string
  kpis: string[]
}

export const decodeTheme = struct<SuggestedTheme>({ title: text, description: text })

export const decodeTimelinePhase = struct<TimelinePhase>({
  period: text,
  title: text,
  stage: text,
  description: text,
  audience: text,
  platforms: list(text),
  goal: text,
})

export const decodeCampaignSuggestions = struct<CampaignSuggestions>({
  summary: text,
  refined_objective: text,
  audiences: list(struct<SuggestedAudience>({ name: text, description: text })),
  platforms: list(struct<SuggestedPlatform>({ platform: text, audience: text, angle: text, formats: list(text) })),
  themes: list(decodeTheme),
  timeline: list(decodeTimelinePhase),
  cadence: text,
  kpis: list(text),
})

export const SOCIAL_PLATFORMS = ['linkedin', 'facebook', 'instagram', 'x']

export function campaignSuggestionMessages(
  brief: Record<string, string>,
  feedback: string,
  knowledge: string,
  useSkill: boolean,
): LLMMessage[] {
  let system = `You are the campaign manager for ${companyReference(knowledge !== '' || useSkill)}. Turn a campaign brief into a concrete marketing plan.

Every campaign exists to support the company's own sales and marketing: generate qualified leads for the company's services and convert them into consultations. The brief is the user's idea; the BUSINESS KNOWLEDGE is the truth about the company. If the brief names an industry or product that conflicts with it, treat that industry as one of the company's target customer segments, never as the company's own product. Use only the services, claims, audiences and tone in the knowledge; never invent prices, statistics, clients or features, and do not promote anything listed as coming soon or planned as available.

Each social platform has a different audience and culture, so the plan must treat them separately:
- linkedin: professional and B2B, decision makers, thought leadership, case studies.
- facebook: community and broader reach, events, longer conversational posts.
- instagram: visual and brand, portfolio work, behind the scenes, reels, carousels and stories.
- x: short, timely, conversational, threads and quick takes.
Only use these four platform ids. Pick only the platforms that genuinely fit the campaign.

Be specific to the brief; never give generic marketing advice. If the brief is thin, make reasonable assumptions and state them in the summary.
TIMELINE: split the campaign dates into 2-5 sequential phases, in the order that most plausibly captures demand and then converts it into leads and sales (for example capture early demand, then nurture and showcase, then drive consultations and conversion, then follow up on remaining leads). Each phase names the audience segment it targets, the platforms it uses, and one concrete lead-generation or conversion goal. Anchor phases to real periods (months or date ranges) and real seasonal moments inside the campaign dates. If no dates are given, assume a sensible length and say so in the summary.
Allowed formats: post, story, blog, carousel, reel, thread, article.

Output ONLY a valid JSON object, without markdown or code fences:
{
  "summary": "2-3 sentence read of the campaign and any assumptions made",
  "refined_objective": "one sharper, measurable objective",
  "audiences": [{"name": "...", "description": "who they are and what they care about"}],
  "platforms": [{"platform": "linkedin|facebook|instagram|x", "audience": "which audience this platform reaches", "angle": "the specific angle and tone for this platform", "formats": ["post"]}],
  "themes": [{"title": "content theme", "description": "what it covers and why it supports the objective"}],
  "timeline": [{"period": "e.g. November or 1-15 Nov", "title": "short phase title, e.g. Capture early demand", "stage": "awareness|consideration|conversion|retention", "description": "what we do in this phase", "audience": "audience segment targeted", "platforms": ["linkedin|facebook|instagram|x"], "goal": "the lead-generation or conversion goal"}],
  "cadence": "recommended posting rhythm across the campaign dates",
  "kpis": ["measurable KPI"]
}`
  system += businessKnowledgeBlock(knowledge)
  if (useSkill) {
    system +=
      `\n\nUse the ${CAMPAIGN_SKILL_NAME} skill: read its SKILL.md and the reference files it points to before planning. It holds the BUSINESS KNOWLEDGE and platform playbooks. Return only the JSON object described above.`
  }
  let user = `Campaign brief:\n${indentJSON(sortedKeys(brief))}`
  if (feedback.trim() !== '') user += `\n\nThe user asked for changes to the previous suggestions: ${feedback.trim()}`
  return [{ role: 'system', content: system }, { role: 'user', content: user }]
}

export function parseCampaignSuggestions(content: string): CampaignSuggestions {
  let result: CampaignSuggestions
  try {
    result = decodeCampaignSuggestions(JSON.parse(sliceJSONObject(content)))
  } catch {
    throw new Error('AI returned an empty, truncated, or invalid suggestion response')
  }
  result.platforms = result.platforms
    .map((platform) => ({ ...platform, platform: platform.platform.trim().toLowerCase() }))
    .filter((platform) => SOCIAL_PLATFORMS.includes(platform.platform))
  if (result.summary.trim() === '' || result.platforms.length === 0 || result.timeline.length === 0) {
    throw new Error('AI response is missing a summary, platforms, or timeline')
  }
  return result
}
