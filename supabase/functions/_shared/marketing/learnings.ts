import type { LLMMessage } from '../llm.ts'
import { list, struct, text } from './decode.ts'
import { KNOWLEDGE_CATEGORIES } from './knowledge.ts'
import { byteLength, capitalize, indentJSON, sliceJSONObject, sortedKeys } from './text.ts'

export const MAX_LEARNINGS_PER_SAVE = 5

export interface LearningEntry {
  title: string
  category: string
  content: string
}

export const decodeLearningEntry = struct<LearningEntry>({ title: text, category: text, content: text })

export type LearningKind = 'campaign' | 'email template'

// What a durable lesson looks like for each kind of source.
const LESSON_HINTS: Record<LearningKind, string> = {
  'campaign':
    'an audience that responded, a platform or format that worked or flopped, a message or call to action that converted, timing, a mistake to avoid',
  'email template':
    'a subject line or opening that got replies, a length or structure that worked, a call to action that converted, an audience or industry that responded, wording that put people off',
}

export function learningDraftMessages(kind: LearningKind, brief: Record<string, string>, outcome: string, knowledge: string): LLMMessage[] {
  let system = `You maintain the knowledge base that guides the company's marketing campaigns and sales emails.
Given a ${kind} and the user's account of how it performed, propose 0 to 3 durable lessons worth remembering.

A good lesson is reusable in future ${kind}s (${LESSON_HINTS[kind]}). It is standalone and specific enough to act on.
Rules:
- Use ONLY what the user's account states. Never invent results, numbers or causes. State uncertainty plainly.
- Do not repeat anything already in the existing knowledge; skip lessons that are one-off trivia about this single ${kind}.
- If the account holds nothing durable, return an empty list.
- Category must be one of: ${KNOWLEDGE_CATEGORIES.join(', ')}. Use "learned" unless another category clearly fits.
- Title under 80 characters. Content 1-4 sentences.

Output ONLY a valid JSON object, without markdown or code fences:
{"entries": [{"title": "...", "category": "learned", "content": "..."}]}`
  if (knowledge !== '') system += `\n\n=== EXISTING KNOWLEDGE ===\n${knowledge}\n=== END EXISTING KNOWLEDGE ===`
  return [
    { role: 'system', content: system },
    { role: 'user', content: `${capitalize(kind)}:\n${indentJSON(sortedKeys(brief))}\n\nHow it went:\n${outcome.trim()}` },
  ]
}

export function cleanLearningEntry(entry: LearningEntry): LearningEntry | null {
  const title = entry.title.trim()
  const content = entry.content.trim()
  let category = entry.category.trim().toLowerCase()
  if (!KNOWLEDGE_CATEGORIES.includes(category)) category = 'learned'
  if (title === '' || content === '' || byteLength(title) > 200 || byteLength(content) > 20_000) return null
  return { title, category, content }
}

export function parseLearningEntries(content: string): LearningEntry[] {
  let entries: LearningEntry[]
  try {
    entries = struct<{ entries: LearningEntry[] }>({ entries: list(decodeLearningEntry) })(JSON.parse(sliceJSONObject(content))).entries
  } catch {
    throw new Error('AI returned an empty, truncated, or invalid learnings response')
  }
  return entries.map(cleanLearningEntry).filter((entry): entry is LearningEntry => entry !== null)
}
