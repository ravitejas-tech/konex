import type { LLMMessage } from '../llm.ts'
import type { VisualGenerator } from './generators.ts'
import { truncate } from './text.ts'

export const PLATFORM_LABELS: Record<string, string> = { linkedin: 'LinkedIn', facebook: 'Facebook', instagram: 'Instagram', x: 'X' }

export function visualAspectRatio(platform: string, format: string): string {
  if (format === 'story' || format === 'reel') return '9:16'
  if (platform === 'instagram') return '3:4'
  if (platform === 'linkedin' && format === 'carousel') return '1:1'
  return '16:9'
}

export interface VisualContext {
  calendar_entry?: { description: string; title: string }
  campaign?: { name: string; objective: string; purpose: string }
  post: { copy: string; format: string; platform: string; visual_brief: string }
}

export interface VisualBrief {
  prompt: string
  summary: string
}

export function visualPromptMessages(
  context: VisualContext,
  design: string,
  instruction: string,
  aspect: string,
  generator: Pick<VisualGenerator, 'kind' | 'startImage'>,
  knowledge: string,
  useSkill: boolean,
): LLMMessage[] {
  let task = `Write one prompt for an image model that renders the visual for a social media post.
- Photographic or photoreal 3D render style; describe subject, composition, camera, lighting, materials, background and colour precisely.
- Frame for a ${aspect} image and leave clean negative space where a headline could sit.`
  if (generator.kind === 'video') {
    task = `Write one prompt for a video model that renders a short ${aspect} clip for a social media reel or story.
- Describe the motion second by second: camera move, what moves in the scene, pacing, lighting changes. Keep it to one continuous shot.
- Photoreal, premium, calm motion; no fast cuts.`
    if (generator.startImage) {
      task += '\n- The clip starts from a provided start frame: describe how that frame comes alive; do not describe a different scene.'
    }
  }
  let system = `You are the brand's art director. ${task}

When a DESIGN SYSTEM is provided, the result must belong to the brand as defined there: its mood, light, palette, surfaces and restraint. It must support the post and the company's business as described in the BUSINESS KNOWLEDGE, so favour scenes that show what the company actually offers over generic stock imagery.
Rules:
- Do not ask for any text, words, logos, client logos, UI text or watermarks.
- Do not show real people's faces unless the post needs a person; never imitate a real brand's products or packaging.
- If reference media are attached, they are the company's or the user's references: match their look, product and style.
- Under 3000 characters; precise, not wordy.

Output ONLY a valid JSON object, without markdown or code fences:
{"prompt": "the prompt", "summary": "one sentence describing the planned visual"}`
  if (design !== '') system += `\n\n=== DESIGN SYSTEM ===\n${design}\n=== END DESIGN SYSTEM ===`
  if (knowledge !== '') system += `\n\n=== BUSINESS KNOWLEDGE ===\n${knowledge}\n=== END BUSINESS KNOWLEDGE ===`
  if (useSkill) {
    system += '\n\nUse the campaign-manager skill for the business knowledge. Return only the JSON object described above.'
  }
  let user = 'Post that needs a visual:\n' + JSON.stringify(context, null, 2)
  if (instruction.trim() !== '') user += '\n\nDirection from the user: ' + instruction.trim()
  return [
    { role: 'system', content: system },
    { role: 'user', content: user },
  ]
}

export function parseVisualBrief(content: string): VisualBrief {
  let text = content.trim()
  const start = text.indexOf('{')
  const end = text.lastIndexOf('}')
  if (start >= 0 && end > start) text = text.slice(start, end + 1)
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    throw new Error('AI returned an empty or invalid visual brief')
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('AI returned an empty or invalid visual brief')
  }
  const { prompt, summary } = parsed as { prompt?: unknown; summary?: unknown }
  if ((prompt != null && typeof prompt !== 'string') || (summary != null && typeof summary !== 'string')) {
    throw new Error('AI returned an empty or invalid visual brief')
  }
  const brief = { prompt: truncate((prompt ?? '').trim(), 5_000), summary: summary ?? '' }
  if (brief.prompt === '') throw new Error('AI returned no prompt')
  return brief
}
