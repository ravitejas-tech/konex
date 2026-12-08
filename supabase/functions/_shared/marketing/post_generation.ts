import type { LLMMessage } from '../llm.ts'
import { struct, text } from './decode.ts'
import { POST_WRITING_RULES } from './calendar.ts'
import { businessKnowledgeBlock, CAMPAIGN_SKILL_HINT, companyReference } from './prompts.ts'
import { byteLength, indentJSON, sliceJSONObject, sortedKeys, truncateBytes } from './text.ts'

export interface PostGenerationResult {
  copy: string
  visual_brief: string
  hashtags: string
  summary: string
}

const decodePostGeneration = struct<PostGenerationResult>({ copy: text, visual_brief: text, hashtags: text, summary: text })

export function postGenerationMessages(
  context: Record<string, unknown>,
  instruction: string,
  knowledge: string,
  useSkill: boolean,
): LLMMessage[] {
  let system = `You are the campaign manager for ${companyReference(knowledge !== '' || useSkill)}. Rewrite ONE social media post for the platform given, keeping its calendar topic.

The post must support the company's own sales and marketing and follow the company's style from the BUSINESS KNOWLEDGE. Use only services, claims and clients stated there; never invent prices, statistics or results; never present anything marked coming soon or planned as available. Customer industries are not the company's products.
If reviewer feedback is given, fix exactly what it asks. If the user gives an instruction, follow it. Otherwise write a stronger version of the current post.

${POST_WRITING_RULES}

Output ONLY a valid JSON object, without markdown or code fences:
{"copy": "the full post text", "visual_brief": "...", "hashtags": "...", "summary": "one sentence on what you changed"}`
  system += businessKnowledgeBlock(knowledge)
  if (useSkill) system += CAMPAIGN_SKILL_HINT
  let user = `Post to rewrite:\n${indentJSON(sortedKeys(context))}`
  if (instruction.trim() !== '') user += `\n\nInstruction from the user: ${instruction.trim()}`
  return [{ role: 'system', content: system }, { role: 'user', content: user }]
}

export function parsePostGeneration(content: string): PostGenerationResult {
  let result: PostGenerationResult
  try {
    result = decodePostGeneration(JSON.parse(sliceJSONObject(content)))
  } catch {
    throw new Error('AI returned an empty, truncated, or invalid post')
  }
  const copy = result.copy.trim()
  if (copy === '' || byteLength(copy) > 20_000) throw new Error('AI returned no usable post copy')
  return {
    copy,
    visual_brief: truncateBytes(result.visual_brief.trim(), 5_000),
    hashtags: truncateBytes(result.hashtags.trim(), 1_000),
    summary: result.summary,
  }
}
