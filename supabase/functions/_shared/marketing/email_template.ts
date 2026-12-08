import { extractJSONObject, type LLMMessage } from '../llm.ts'
import { list, nullable, struct, text } from './decode.ts'
import { indentJSON, sortedKeys } from './text.ts'

export interface ChatTurn {
  role: string
  content: string
}

export interface AITemplateRequest {
  prompt: string
  lead_id: string
  campaign_id: string
  history: ChatTurn[]
  current_subject: string
  current_body: string
}

export const decodeAITemplateRequest = struct<AITemplateRequest>({
  prompt: text,
  lead_id: text,
  campaign_id: text,
  history: list(struct<ChatTurn>({ role: text, content: text })),
  current_subject: text,
  current_body: text,
})

export interface AITemplateResponse {
  name: string
  subject: string
  body: string
  reply: string | null
}

const decodeAITemplateResponse = struct<AITemplateResponse>({ name: text, subject: text, body: text, reply: nullable(text) })

export type Personalization = Record<string, Record<string, string>>

export function aiTemplateSenderName(user: { name: string; username: string } | null): string {
  if (!user) return ''
  return user.name.trim() || user.username.trim()
}

// The email prompt. knowledge is the knowledge base from every bucket; it is empty when the store
// has no active entries.
export function aiTemplateMessages(
  input: AITemplateRequest,
  personalization: Personalization,
  senderName: string,
  knowledge: string,
): LLMMessage[] {
  const signOff = senderName === ''
    ? '- Sign off with {sender_name}; never invent a sender name.'
    : `- The email is written by the logged-in user, ${senderName}. Sign off with exactly that name, ` +
      'never {sender_name}, another placeholder, or an invented name.'
  const placeholderRules = 'lead' in personalization
    ? `PERSONALIZATION - a specific lead IS linked:
- Use the lead's REAL name, company, title, and industry directly in the copy.
- Do NOT use {name}, {company}, {title}, or {industry} placeholders.
` + signOff
    : `PERSONALIZATION - NO specific lead is linked (THIS IS A REUSABLE TEMPLATE):
- Address the recipient with {name}, never an invented name or "there".
- Use {company}, {title}, and {industry} for recipient details; never invent concrete values.
- All four exact recipient tokens must appear literally in the body, curly braces included.
- A template with zero placeholders is WRONG; it cannot be reused.
` + signOff
  let system = `You are Konex's Expert AI Email Copywriter for a premium B2B marketing automation platform.
Write high-converting, professional, deeply personalized sales/marketing emails.

CRITICAL - Context Usage Rules:
- If lead context is provided, use their name, company, title, industry, and notes naturally.
- If campaign context is provided, align the angle, tone, subject, and call-to-action with its objective and purpose.
- Combine both contexts when provided. Without context, use only the user's prompt.

CONVERSATION - when asked to adjust, refine, or rewrite, edit your most recent draft.
Keep what works and change only what was requested; do not start over.

${placeholderRules}

Output ONLY a valid JSON object, without markdown or code fences:
{
  "name": "A short descriptive template name reflecting any lead/campaign context",
  "subject": "The email subject line, personalized when context is available",
  "body": "The full HTML email body using <p>, <strong>, <br>, <a> tags",
  "reply": "A friendly first-person chat message (1-2 sentences) describing exactly what you wrote or changed this turn. Do not include the email body here."
}`
  if (knowledge !== '') {
    system += `

BUSINESS KNOWLEDGE - the truth about the sender's company:
- Use only the services, claims, audiences, proof and tone it states. Never invent prices, statistics, clients or features, and never offer anything listed as coming soon or planned as available.
- Follow the email template knowledge for structure, voice, calls to action and signature. The campaign knowledge is background on the business.
- Lessons learned there come from real results; prefer them over generic best practice.

=== KNOWLEDGE BASE ===
${knowledge}
=== END KNOWLEDGE BASE ===`
  }
  const parts = [`User Prompt: ${input.prompt}`]
  if (input.current_subject.trim() !== '' || input.current_body.trim() !== '') {
    parts.push(
      '=== CURRENT TEMPLATE OPEN IN THE EDITOR (edit THIS) ===\n' +
        `Subject: ${input.current_subject}\nBody (HTML):\n${input.current_body}` +
        '\n=======================================================\n' +
        "The user's request refers to the template above. Modify it as asked and return the FULL updated template; keep everything not explicitly asked to change.",
    )
  }
  if (Object.keys(personalization).length > 0) {
    const context = sortedKeys(Object.fromEntries(Object.entries(personalization).map(([key, fields]) => [key, sortedKeys(fields)])))
    parts.push(
      `=== CONTEXT TO USE FOR PERSONALIZATION ===\n${indentJSON(context)}` +
        '\n==========================================\nIMPORTANT: Use every provided field to personalize the email. Do not ignore any details.',
    )
  }
  const messages: LLMMessage[] = [{ role: 'system', content: system }]
  for (const turn of input.history) {
    if ((turn.role === 'user' || turn.role === 'assistant') && turn.content !== '') {
      messages.push({ role: turn.role, content: turn.content })
    }
  }
  messages.push({ role: 'user', content: parts.join('\n\n') })
  return messages
}

export function parseAITemplate(content: string): AITemplateResponse {
  let result: AITemplateResponse
  try {
    result = decodeAITemplateResponse(JSON.parse(extractJSONObject(content)))
  } catch {
    throw new Error('AI returned an empty, blocked, truncated, or invalid template response')
  }
  if (result.name.trim() === '' || result.subject.trim() === '' || result.body.trim() === '') {
    throw new Error('AI response is missing a template name, subject, or body')
  }
  return result
}
