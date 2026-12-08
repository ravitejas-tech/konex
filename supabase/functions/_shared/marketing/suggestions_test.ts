import { assert, assertEquals, assertStringIncludes, assertThrows } from '@std/assert'
import { campaignSuggestionMessages, parseCampaignSuggestions } from './suggestions.ts'

const VALID = JSON.stringify({
  summary: 'A focused launch.',
  refined_objective: '20 consultations',
  platforms: [
    { platform: ' LinkedIn ', audience: 'Buyers', angle: 'Proof', formats: ['post'] },
    { platform: 'tiktok', audience: 'Teens', angle: 'Fun', formats: ['reel'] },
  ],
  timeline: [{ period: 'November', title: 'Capture demand', stage: 'awareness', platforms: ['linkedin'] }],
})

Deno.test('suggestions keep only the four supported platforms', () => {
  const result = parseCampaignSuggestions('Here you go:\n' + VALID)
  assertEquals(result.platforms.map((p) => p.platform), ['linkedin'])
  assertEquals(result.kpis, [])
  assertEquals(result.timeline[0].goal, '')
})

Deno.test('suggestions need a summary, a platform and a timeline', () => {
  assertThrows(() => parseCampaignSuggestions('not json'), Error, 'invalid suggestion response')
  assertThrows(() => parseCampaignSuggestions('{"summary":"s","platforms":[{"platform":"tiktok"}],"timeline":[{}]}'), Error, 'missing')
  assertThrows(() => parseCampaignSuggestions('{"summary":" ","platforms":[{"platform":"x"}],"timeline":[{}]}'), Error, 'missing')
  assertThrows(() => parseCampaignSuggestions('{"summary":"s","platforms":[{"platform":"x"}],"timeline":[]}'), Error, 'missing')
  assertThrows(() => parseCampaignSuggestions('{"summary":"s","platforms":[{"platform":"x"}],"timeline":[{}],"kpis":"many"}'))
})

Deno.test('the planning prompt takes the company from the knowledge', () => {
  const [system, user] = campaignSuggestionMessages({ name: 'Acme launch', start_date: '2026-11-01' }, ' more retail ', 'Acme builds widgets.', false)
  assert(system.content.startsWith('You are the campaign manager for the company described in the BUSINESS KNOWLEDGE.'))
  assertStringIncludes(system.content, "Every campaign exists to support the company's own sales and marketing")
  assertStringIncludes(system.content, '=== BUSINESS KNOWLEDGE ===\nAcme builds widgets.\n=== END BUSINESS KNOWLEDGE ===')
  assert(user.content.startsWith('Campaign brief:\n{\n  "name": "Acme launch",\n  "start_date": "2026-11-01"\n}'))
  assert(user.content.endsWith('The user asked for changes to the previous suggestions: more retail'))

  const skill = campaignSuggestionMessages({}, '', '', true)[0].content
  assertStringIncludes(skill, 'Use the campaign-manager skill: read its SKILL.md and the reference files it points to before planning.')
  const bare = campaignSuggestionMessages({}, '', '', false)[0].content
  assert(bare.startsWith('You are the campaign manager for the company. '))
})
