import { assert, assertEquals, assertFalse, assertStringIncludes, assertThrows } from '@std/assert'
import { parseVisualBrief, visualAspectRatio, visualPromptMessages } from './prompt.ts'
import { truncate } from './text.ts'

Deno.test('aspect ratio follows platform and format', () => {
  const cases: [string, string, string][] = [
    ['instagram', 'reel', '9:16'],
    ['instagram', 'post', '3:4'],
    ['linkedin', 'carousel', '1:1'],
    ['x', 'post', '16:9'],
    ['facebook', 'story', '9:16'],
  ]
  for (const [platform, format, want] of cases) assertEquals(visualAspectRatio(platform, format), want)
})

Deno.test('the brief is read from fenced or bare JSON', () => {
  assertEquals(parseVisualBrief('```json\n{"prompt":" a lit kiosk ","summary":"s"}\n```'), { prompt: 'a lit kiosk', summary: 's' })
  assertThrows(() => parseVisualBrief('{"prompt":""}'), Error, 'AI returned no prompt')
  assertThrows(() => parseVisualBrief('no json here'), Error, 'invalid visual brief')
  assertThrows(() => parseVisualBrief('{"prompt": 5}'), Error, 'invalid visual brief')
})

Deno.test('the prompt is capped at 5000 bytes', () => {
  const brief = parseVisualBrief(JSON.stringify({ prompt: 'é'.repeat(4_000) }))
  assertEquals(new TextEncoder().encode(brief.prompt).length, 5_000)
  assertEquals(truncate('aé', 2), 'a')
})

Deno.test('the art director prompt is brand neutral and carries the design system and knowledge', () => {
  const context = { post: { copy: 'Copy', format: 'post', platform: 'Instagram', visual_brief: 'A kiosk' } }
  const [system, user] = visualPromptMessages(
    context,
    'Use warm light.',
    'brighter',
    '3:4',
    { kind: 'image', startImage: false },
    'We sell kiosks.',
    false,
  )
  assertStringIncludes(system.content, "You are the brand's art director.")
  assertStringIncludes(system.content, '=== DESIGN SYSTEM ===\nUse warm light.\n=== END DESIGN SYSTEM ===')
  assertStringIncludes(system.content, '=== BUSINESS KNOWLEDGE ===\nWe sell kiosks.\n=== END BUSINESS KNOWLEDGE ===')
  assertStringIncludes(system.content, "the company's or the user's references")
  assertStringIncludes(system.content, 'Frame for a 3:4 image')
  assertFalse(/thob|ember/i.test(system.content))
  assertStringIncludes(user.content, '"visual_brief": "A kiosk"')
  assert(user.content.endsWith('Direction from the user: brighter'))
})

Deno.test('video prompts describe motion and the start frame', () => {
  const context = { post: { copy: '', format: 'reel', platform: 'Instagram', visual_brief: '' } }
  const [system] = visualPromptMessages(context, '', '', '9:16', { kind: 'video', startImage: true }, '', true)
  assertStringIncludes(system.content, 'short 9:16 clip')
  assertStringIncludes(system.content, 'provided start frame')
  assertStringIncludes(system.content, 'Use the campaign-manager skill')
  assertFalse(system.content.includes('=== DESIGN SYSTEM'))
})
