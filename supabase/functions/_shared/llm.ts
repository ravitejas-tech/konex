import { env } from './env.ts'

export interface LLMMessage {
  role: 'system' | 'user' | 'assistant'
  content: string
}

export interface LLMConfig {
  provider: string
  model: string
  key: string
}

const KEY_VARS: Record<string, string> = {
  google: 'GEMINI_API_KEY',
  openai: 'OPENAI_API_KEY',
  anthropic: 'ANTHROPIC_API_KEY',
  mistral: 'MISTRAL_API_KEY',
  cohere: 'COHERE_API_KEY',
}

export class LLMConfigError extends Error {}

export function loadAIConfig(): LLMConfig {
  const config: LLMConfig = {
    provider: env('LLM_PROVIDER').toLowerCase() || 'google',
    model: env('LLM_MODEL'),
    key: env('LLM_API_KEY'),
  }
  const keyVar = KEY_VARS[config.provider]
  if (!keyVar) throw new LLMConfigError('Unsupported LLM_PROVIDER. Use google, openai, anthropic, mistral, or cohere.')
  if (config.model === '') {
    if (config.provider !== 'google') throw new LLMConfigError('LLM_MODEL must be set for the configured provider.')
    config.model = 'gemini-2.5-flash'
  }
  const prefix = config.provider === 'google' ? 'gemini/' : `${config.provider}/`
  if (config.model.startsWith(prefix)) config.model = config.model.slice(prefix.length)
  if (config.model === '') throw new LLMConfigError('LLM_MODEL cannot be empty.')
  if (config.key === '') config.key = env(keyVar)
  if (config.key === '') {
    throw new LLMConfigError(`AI generation is not configured: set LLM_API_KEY or ${keyVar} on the server.`)
  }
  return config
}

const MAX_RESPONSE_BYTES = 2 << 20

export async function callLLM(config: LLMConfig, messages: LLMMessage[], timeoutMs = 90_000): Promise<string> {
  let endpoint = ''
  let payload: Record<string, unknown> = { model: config.model, messages }
  switch (config.provider) {
    case 'google':
      endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(config.model)}:generateContent`
      payload = {
        systemInstruction: { parts: [{ text: messages[0].content }] },
        contents: messages.slice(1).map((m) => ({ role: m.role === 'assistant' ? 'model' : m.role, parts: [{ text: m.content }] })),
        generationConfig: { responseMimeType: 'application/json' },
      }
      break
    case 'openai':
      endpoint = 'https://api.openai.com/v1/chat/completions'
      break
    case 'mistral':
      endpoint = 'https://api.mistral.ai/v1/chat/completions'
      break
    case 'anthropic':
      endpoint = 'https://api.anthropic.com/v1/messages'
      payload.system = messages[0].content
      payload.messages = messages.slice(1)
      payload.max_tokens = 16000
      break
    case 'cohere':
      endpoint = 'https://api.cohere.com/v2/chat'
      break
    default:
      throw new Error('unsupported AI provider')
  }
  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  if (config.provider === 'google') headers['x-goog-api-key'] = config.key
  else if (config.provider === 'anthropic') {
    headers['x-api-key'] = config.key
    headers['anthropic-version'] = '2023-06-01'
  } else headers.Authorization = `Bearer ${config.key}`

  let response: Response
  try {
    response = await fetch(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
      redirect: 'manual',
      signal: AbortSignal.timeout(timeoutMs),
    })
  } catch {
    throw new Error('AI provider request failed or timed out')
  }
  if (response.status < 200 || response.status >= 300) {
    await response.body?.cancel()
    throw new Error(`AI provider returned HTTP ${response.status}`)
  }
  const text = await response.text()
  if (text.length > MAX_RESPONSE_BYTES) throw new Error('could not read AI provider response or response exceeded 2 MiB')
  // deno-lint-ignore no-explicit-any
  let envelope: any
  try {
    envelope = JSON.parse(text)
  } catch {
    throw new Error('AI provider returned invalid JSON')
  }
  // deno-lint-ignore no-explicit-any
  const textParts = (parts: any[] | undefined) => (parts ?? []).filter((p) => p?.type === 'text').map((p) => p.text ?? '').join('')
  switch (config.provider) {
    case 'google': {
      const candidate = envelope?.candidates?.[0]
      // deno-lint-ignore no-explicit-any
      return candidate?.finishReason === 'STOP' ? (candidate.content?.parts ?? []).map((p: any) => p?.text ?? '').join('') : ''
    }
    case 'anthropic':
      return envelope?.stop_reason === 'end_turn' ? textParts(envelope.content) : ''
    case 'cohere':
      return envelope?.finish_reason === 'COMPLETE' ? textParts(envelope.message?.content) : ''
    default: {
      const choice = envelope?.choices?.[0]
      return choice?.finish_reason === 'stop' ? String(choice.message?.content ?? '') : ''
    }
  }
}

export function extractJSONObject(content: string): string {
  let text = content.trim()
  if (text.startsWith('```')) {
    text = text.replace(/^```(?:json)?/, '').replace(/```$/, '').trim()
  }
  if (!text.startsWith('{')) {
    const start = text.indexOf('{')
    const end = text.lastIndexOf('}')
    if (start >= 0 && end > start) text = text.slice(start, end + 1)
  }
  return text
}
