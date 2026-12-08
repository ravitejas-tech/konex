import { type LLMConfig, type LLMMessage, loadAIConfig } from '../llm.ts'
import { isPlainObject, list, raw, struct, text } from './decode.ts'
import { CAMPAIGN_SKILL_NAME, EMAIL_SKILL_NAME } from './prompts.ts'
import { CAMPAIGN_MANAGER_FILES } from './skills/campaign_manager.ts'
import { EMAIL_WRITER_FILES } from './skills/email_writer.ts'

export const SKILLS_API_BASE = 'https://api.anthropic.com/v1/skills'
export const KNOWLEDGE_SKILL_FILE = 'references/knowledge.md'
const MESSAGES_URL = 'https://api.anthropic.com/v1/messages'
const MAX_SKILL_TURNS = 5
const SKILL_RESPONSE_LIMIT = 8 << 20
const CODE_EXECUTION_TOOL = 'code_execution_20250825'

export type FetchFn = typeof fetch

// A Claude skill published from one knowledge base bucket. Its playbooks are bundled under its name;
// its knowledge file is generated from the bucket and carries the other buckets as background.
export interface KnowledgeSkill {
  bucket: string
  name: string
  // Set to "off" to switch the skill off at runtime and fall back to inline prompts.
  disableEnv: string
  files: Record<string, string>
}

export const KNOWLEDGE_SKILLS: KnowledgeSkill[] = [
  { bucket: 'campaigns', name: CAMPAIGN_SKILL_NAME, disableEnv: 'CAMPAIGN_SKILL', files: CAMPAIGN_MANAGER_FILES },
  { bucket: 'email_templates', name: EMAIL_SKILL_NAME, disableEnv: 'EMAIL_SKILL', files: EMAIL_WRITER_FILES },
]

export function skillForBucket(bucket: string): KnowledgeSkill | undefined {
  return KNOWLEDGE_SKILLS.find((skill) => skill.bucket === bucket)
}

export interface SkillFile {
  path: string
  data: string
}

export async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('')
}

// The skill's bundled files plus a knowledge file generated from the knowledge base (rendered with
// the skill's bucket as primary), each under the skill's folder name.
export async function buildSkillFiles(skill: KnowledgeSkill, knowledge: string): Promise<{ files: SkillFile[]; hash: string }> {
  if (knowledge === '') throw new Error('the knowledge base has no active entries to publish')
  const files = Object.keys(skill.files)
    .sort()
    .map((path) => ({ path: `${skill.name}/${path}`, data: skill.files[path] }))
  const doc = `# Company knowledge\n\nGenerated from the Konex knowledge base. Edit it there, not here.\n\n${knowledge}\n`
  files.push({ path: `${skill.name}/${KNOWLEDGE_SKILL_FILE}`, data: doc })
  return { files, hash: await sha256Hex(knowledge) }
}

export function skillsAPIKey(): string {
  const config = loadAIConfig()
  if (config.provider !== 'anthropic') throw new Error('Claude skills need LLM_PROVIDER=anthropic.')
  return config.key
}

export function skillEnabled(skill: KnowledgeSkill, config: LLMConfig): boolean {
  return config.provider === 'anthropic' && (Deno.env.get(skill.disableEnv) ?? '').toLowerCase() !== 'off'
}

function escapeQuotes(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')
}

export function multipartBody(files: SkillFile[], boundary: string): Uint8Array<ArrayBuffer> {
  const encoder = new TextEncoder()
  const chunks: Uint8Array[] = []
  files.forEach((file, index) => {
    chunks.push(encoder.encode(
      `${index === 0 ? '' : '\r\n'}--${boundary}\r\n` +
        `Content-Disposition: form-data; name="files[]"; filename="${escapeQuotes(file.path)}"\r\n` +
        'Content-Type: application/octet-stream\r\n\r\n',
    ))
    chunks.push(encoder.encode(file.data))
  })
  chunks.push(encoder.encode(`${files.length === 0 ? '' : '\r\n'}--${boundary}--\r\n`))
  const body = new Uint8Array(chunks.reduce((size, chunk) => size + chunk.length, 0))
  let offset = 0
  for (const chunk of chunks) {
    body.set(chunk, offset)
    offset += chunk.length
  }
  return body
}

function randomBoundary(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(30)), (b) => b.toString(16).padStart(2, '0')).join('')
}

async function readLimited(response: Response): Promise<string> {
  let data = ''
  try {
    data = await response.text()
  } catch {
    data = ''
  }
  return data.length > SKILL_RESPONSE_LIMIT ? data.slice(0, SKILL_RESPONSE_LIMIT) : data
}

// The human message of an Anthropic error body, without echoing request data.
export function apiErrorMessage(data: string): string {
  try {
    const parsed = JSON.parse(data)
    const message = isPlainObject(parsed) && isPlainObject(parsed.error) ? parsed.error.message : undefined
    if (typeof message === 'string' && message !== '') return message
  } catch {
    // not JSON
  }
  return 'no details'
}

const decodeUploadResult = struct<{ id: string; latest_version_id: string }>({ id: text, latest_version_id: text })

export async function uploadSkill(
  endpoint: string,
  key: string,
  files: SkillFile[],
  signal: AbortSignal,
  fetchFn: FetchFn = fetch,
): Promise<{ id: string; latest_version_id: string }> {
  const boundary = randomBoundary()
  let response: Response
  try {
    response = await fetchFn(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': `multipart/form-data; boundary=${boundary}`,
        'x-api-key': key,
        'anthropic-version': '2023-06-01',
      },
      body: multipartBody(files, boundary),
      redirect: 'manual',
      signal,
    })
  } catch {
    throw new Error('skills request failed or timed out')
  }
  const data = await readLimited(response)
  if (response.status < 200 || response.status >= 300) {
    throw new Error(`Claude API returned HTTP ${response.status}: ${apiErrorMessage(data)}`)
  }
  let result: { id: string; latest_version_id: string }
  try {
    result = decodeUploadResult(JSON.parse(data))
  } catch {
    throw new Error('Claude API returned an unexpected skills response')
  }
  if (result.id === '') throw new Error('Claude API returned an unexpected skills response')
  return result
}

const decodeSkillReply = struct<{ content: unknown[]; stop_reason: string; container: { id: string } }>({
  content: list(raw),
  stop_reason: text,
  container: struct<{ id: string }>({ id: text }),
})

function replyText(blocks: unknown[]): string {
  let out = ''
  for (const block of blocks) {
    try {
      const parsed = struct<{ type: string; text: string }>({ type: text, text })(block)
      if (parsed.type === 'text') out += parsed.text
    } catch {
      // not a text block
    }
  }
  return out
}

// Runs one request with a custom skill and the code execution tool it needs, resuming paused turns
// in the same container until the model finishes. messages[0] is the system prompt; the rest is the
// conversation, oldest first, ending with the user's turn.
export async function callClaudeWithSkill(
  config: LLMConfig,
  skillId: string,
  messages: LLMMessage[],
  signal: AbortSignal,
  fetchFn: FetchFn = fetch,
): Promise<string> {
  if (messages.length < 2) throw new Error('skill request needs a system and a user message')
  const conversation: unknown[] = messages.slice(1).map((m) => ({ role: m.role, content: m.content }))
  const container: Record<string, unknown> = { skills: [{ type: 'custom', skill_id: skillId, version: 'latest' }] }

  for (let turn = 0; turn < MAX_SKILL_TURNS; turn++) {
    let response: Response
    try {
      response = await fetchFn(MESSAGES_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-api-key': config.key, 'anthropic-version': '2023-06-01' },
        body: JSON.stringify({
          model: config.model,
          max_tokens: 16000,
          system: messages[0].content,
          messages: conversation,
          container,
          tools: [{ type: CODE_EXECUTION_TOOL, name: 'code_execution' }],
        }),
        redirect: 'manual',
        signal,
      })
    } catch {
      throw new Error('AI provider request failed or timed out')
    }
    const data = await readLimited(response)
    if (response.status < 200 || response.status >= 300) {
      throw new Error(`AI provider returned HTTP ${response.status}: ${apiErrorMessage(data)}`)
    }
    let reply: { content: unknown[]; stop_reason: string; container: { id: string } }
    try {
      reply = decodeSkillReply(JSON.parse(data))
    } catch {
      throw new Error('AI provider returned invalid JSON')
    }
    if (reply.stop_reason === 'pause_turn') {
      conversation.push({ role: 'assistant', content: reply.content })
      container.id = reply.container.id
      continue
    }
    if (reply.stop_reason !== 'end_turn') throw new Error(`AI provider stopped with ${JSON.stringify(reply.stop_reason)}`)
    return replyText(reply.content)
  }
  throw new Error('skill run did not finish')
}
