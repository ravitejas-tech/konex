import { sql } from '../db.ts'
import { callLLM, type LLMConfig, type LLMMessage } from '../llm.ts'
import { type AITemplateRequest, type AITemplateResponse, aiTemplateMessages, parseAITemplate, type Personalization } from './email_template.ts'
import { type KnowledgeRecord, renderBrandKnowledge } from './knowledge.ts'
import { EMAIL_SKILL_HINT } from './prompts.ts'
import { callClaudeWithSkill, skillEnabled, skillForBucket } from './skills.ts'
import { errorMessage } from './text.ts'

// Edge Functions stop a request at 150 s of wall clock (free plan), so no AI call chain may run longer.
export const MAX_AI_REQUEST_MS = 140_000
const EMAIL_INLINE_TIMEOUT_MS = 60_000
// Go allowed 150 s for a skill run; it is capped so the 60 s inline fallback still fits the budget.
const EMAIL_SKILL_TIMEOUT_MS = MAX_AI_REQUEST_MS - EMAIL_INLINE_TIMEOUT_MS

function remainingMs(deadline: number): number {
  return Math.max(1, deadline - Date.now())
}

// The active knowledge base entries of every bucket as prompt text, with the given bucket first and
// marked primary. Empty when the store is missing or empty, so generation still works without it.
export async function loadBrandKnowledgeFor(primary = ''): Promise<string> {
  try {
    const records = await sql<KnowledgeRecord[]>`
      select title, category, content, bucket
      from public.brand_knowledge
      where is_active
      order by sort_order, created, id
    `
    return renderBrandKnowledge(records, primary)
  } catch (err) {
    console.warn('Could not load brand knowledge', errorMessage(err))
    return ''
  }
}

export function loadBrandKnowledge(): Promise<string> {
  return loadBrandKnowledgeFor('')
}

// The bucket skill's published id, or '' when skill use is unavailable (not published, switched off
// by its env var, or a provider other than Anthropic).
export async function publishedSkillID(config: LLMConfig, bucket: string): Promise<string> {
  const skill = skillForBucket(bucket)
  if (!skill || !skillEnabled(skill, config)) return ''
  try {
    const rows = await sql<{ skill_id: string }[]>`select skill_id from public.ai_skills where name = ${skill.name}`
    return rows[0]?.skill_id ?? ''
  } catch {
    return ''
  }
}

export type CampaignPromptBuilder = (useSkill: boolean, knowledge: string) => LLMMessage[]

// Sends one campaign prompt to the model. With the published skill it builds a lean prompt (the
// skill carries the knowledge); if that fails, or no skill exists, it falls back to the inline
// prompt with the knowledge base inlined. Both attempts share one deadline.
export async function runCampaignModel(config: LLMConfig, timeoutMs: number, build: CampaignPromptBuilder): Promise<string> {
  const deadline = Date.now() + Math.min(timeoutMs, MAX_AI_REQUEST_MS)
  const skillId = await publishedSkillID(config, 'campaigns')
  if (skillId !== '') {
    let failure = ''
    try {
      const content = await callClaudeWithSkill(config, skillId, build(true, ''), AbortSignal.timeout(remainingMs(deadline)))
      if (content !== '') return content
    } catch (err) {
      failure = errorMessage(err)
    }
    console.warn('Skill planning failed; using the inline prompt', failure)
  }
  const knowledge = await loadBrandKnowledge()
  return callLLM(config, build(false, knowledge), remainingMs(deadline))
}

// Drafts an email template. With the published email skill the knowledge travels in the skill; if
// that fails, or no skill exists, it falls back to the inline prompt with the knowledge base inlined.
export async function runEmailModel(
  config: LLMConfig,
  input: AITemplateRequest,
  personalization: Personalization,
  sender: string,
): Promise<AITemplateResponse> {
  const deadline = Date.now() + MAX_AI_REQUEST_MS
  const skillId = await publishedSkillID(config, 'email_templates')
  if (skillId !== '') {
    const messages = aiTemplateMessages(input, personalization, sender, '')
    messages[0] = { ...messages[0], content: messages[0].content + EMAIL_SKILL_HINT }
    try {
      const content = await callClaudeWithSkill(config, skillId, messages, AbortSignal.timeout(EMAIL_SKILL_TIMEOUT_MS))
      return parseAITemplate(content)
    } catch (err) {
      console.warn('Email skill drafting failed; using the inline prompt', errorMessage(err))
    }
  }
  const knowledge = await loadBrandKnowledgeFor('email_templates')
  const content = await callLLM(
    config,
    aiTemplateMessages(input, personalization, sender, knowledge),
    Math.min(EMAIL_INLINE_TIMEOUT_MS, remainingMs(deadline)),
  )
  return parseAITemplate(content)
}
