import { assert, assertEquals, assertNotEquals, assertRejects, assertStringIncludes } from '@std/assert'
import type { LLMConfig } from '../llm.ts'
import { renderBrandKnowledge } from './knowledge.ts'
import {
  apiErrorMessage,
  buildSkillFiles,
  callClaudeWithSkill,
  type FetchFn,
  KNOWLEDGE_SKILL_FILE,
  KNOWLEDGE_SKILLS,
  skillEnabled,
  skillForBucket,
  uploadSkill,
} from './skills.ts'

const config: LLMConfig = { provider: 'anthropic', model: 'm', key: 'k' }
const never = new AbortController().signal

function json(status: number, body: string): Response {
  return new Response(body, { status, headers: { 'content-type': 'application/json' } })
}

function fakeFetch(handler: (url: string, init: RequestInit) => Response | Promise<Response>): FetchFn {
  return ((input: string | URL | Request, init?: RequestInit) => Promise.resolve(handler(String(input), init ?? {}))) as FetchFn
}

const knowledge = (primary: string) =>
  renderBrandKnowledge([
    { title: 'Offer', category: 'offerings', content: 'Acme builds widgets.', bucket: 'campaigns' },
    { title: 'Signature', category: 'voice', content: 'Sign as the sender.', bucket: 'email_templates' },
  ], primary)

Deno.test('uploadSkill sends every file under its full path', async () => {
  const fetchFn = fakeFetch((_url, init) => {
    const headers = new Headers(init.headers)
    assertEquals(headers.get('x-api-key'), 'k')
    assert(headers.get('anthropic-version'))
    const body = new TextDecoder().decode(init.body as Uint8Array)
    assertStringIncludes(body, 'name="files[]"; filename="s/SKILL.md"')
    assertStringIncludes(body, 'name="files[]"; filename="s/references/a.md"')
    assertStringIncludes(headers.get('content-type') ?? '', 'multipart/form-data; boundary=')
    return json(200, '{"id":"skill_1","latest_version_id":"skver_1"}')
  })
  const result = await uploadSkill('https://example.test/v1/skills', 'k', [{ path: 's/SKILL.md', data: 'a' }, {
    path: 's/references/a.md',
    data: 'b',
  }], never, fetchFn)
  assertEquals(result, { id: 'skill_1', latest_version_id: 'skver_1' })
})

Deno.test('uploadSkill reports the API error message without request data', async () => {
  const fetchFn = fakeFetch(() => json(400, '{"error":{"message":"name must match"}}'))
  const err = await assertRejects(() => uploadSkill('https://example.test', 'k', [{ path: 's/SKILL.md', data: '' }], never, fetchFn))
  assertStringIncludes((err as Error).message, 'name must match')
  assert(!(err as Error).message.includes('"k"'))
  assertEquals(apiErrorMessage('not json'), 'no details')
})

Deno.test('callClaudeWithSkill resumes paused turns in the same container', async () => {
  let calls = 0
  const fetchFn = fakeFetch((_url, init) => {
    calls++
    const body = JSON.parse(init.body as string)
    const skill = body.container.skills[0]
    assertEquals(skill.type, 'custom')
    assertEquals(skill.skill_id, 'skill_1')
    if (calls === 1) {
      return json(200, '{"content":[{"type":"text","text":"working"}],"stop_reason":"pause_turn","container":{"id":"c1"}}')
    }
    assertEquals(body.container.id, 'c1')
    assertEquals(body.messages.length, 2)
    return json(200, '{"content":[{"type":"text","text":"{\\"ok\\":true}"}],"stop_reason":"end_turn"}')
  })
  const text = await callClaudeWithSkill(config, 'skill_1', [{ role: 'system', content: 's' }, { role: 'user', content: 'u' }], never, fetchFn)
  assertEquals(text, '{"ok":true}')
  assertEquals(calls, 2)
})

Deno.test('callClaudeWithSkill treats max_tokens as unfinished', async () => {
  const fetchFn = fakeFetch(() => json(200, '{"content":[],"stop_reason":"max_tokens"}'))
  await assertRejects(
    () => callClaudeWithSkill(config, 'skill_1', [{ role: 'system', content: '' }, { role: 'user', content: '' }], never, fetchFn),
    Error,
    'AI provider stopped with "max_tokens"',
  )
})

Deno.test('callClaudeWithSkill carries the conversation', async () => {
  const fetchFn = fakeFetch((_url, init) => {
    const messages = JSON.parse(init.body as string).messages
    assertEquals(messages.length, 3)
    assertEquals(messages[1].role, 'assistant')
    assertEquals(messages[2].content, 'shorter')
    return json(200, '{"content":[{"type":"text","text":"ok"}],"stop_reason":"end_turn"}')
  })
  await callClaudeWithSkill(config, 'skill_1', [
    { role: 'system', content: 's' },
    { role: 'user', content: 'write' },
    { role: 'assistant', content: 'draft' },
    { role: 'user', content: 'shorter' },
  ], never, fetchFn)
})

Deno.test('each bucket has its own skill with the primary bucket first', async () => {
  const names = new Set(KNOWLEDGE_SKILLS.map((skill) => skill.name))
  assertEquals(names.size, KNOWLEDGE_SKILLS.length)
  const hashes: string[] = []
  for (const skill of KNOWLEDGE_SKILLS) {
    const { files, hash } = await buildSkillFiles(skill, knowledge(skill.bucket))
    assert(hash !== '')
    hashes.push(hash)
    for (const file of files) assert(file.path.startsWith(`${skill.name}/`), `${file.path} is outside the skill folder`)
    const skillMD = files.find((file) => file.path === `${skill.name}/SKILL.md`)
    assert(skillMD, 'missing SKILL.md')
    assertStringIncludes(skillMD.data, `name: ${skill.name}\n`)
    const doc = files.find((file) => file.path === `${skill.name}/${KNOWLEDGE_SKILL_FILE}`)?.data ?? ''
    assert(doc.startsWith('# Company knowledge\n\nGenerated from the Konex knowledge base.'))
    const primary = doc.indexOf('(primary)')
    const background = doc.indexOf('(background)')
    assert(primary >= 0 && background > primary, doc)
    const label = skill.bucket === 'campaigns' ? 'Campaign' : 'Email template'
    assertStringIncludes(doc.slice(Math.max(0, primary - 40), primary), label)
  }
  assertNotEquals(hashes[0], hashes[1])
})

Deno.test('skills are named for their job', () => {
  assertEquals(KNOWLEDGE_SKILLS.map((skill) => [skill.bucket, skill.name, skill.disableEnv]), [
    ['campaigns', 'campaign-manager', 'CAMPAIGN_SKILL'],
    ['email_templates', 'email-writer', 'EMAIL_SKILL'],
  ])
})

Deno.test('a skill without knowledge cannot be built', async () => {
  await assertRejects(() => buildSkillFiles(skillForBucket('campaigns')!, ''), Error, 'no active entries')
})

Deno.test('skills need the anthropic provider and can be switched off', () => {
  const email = skillForBucket('email_templates')!
  const previous = Deno.env.get('EMAIL_SKILL')
  try {
    Deno.env.delete('EMAIL_SKILL')
    assert(skillEnabled(email, config))
    assert(!skillEnabled(email, { ...config, provider: 'google' }))
    Deno.env.set('EMAIL_SKILL', 'OFF')
    assert(!skillEnabled(email, config))
    assert(skillEnabled(skillForBucket('campaigns')!, config))
  } finally {
    if (previous === undefined) Deno.env.delete('EMAIL_SKILL')
    else Deno.env.set('EMAIL_SKILL', previous)
  }
  assertEquals(skillForBucket('unknown'), undefined)
})
