import { assertEquals } from '@std/assert'
import { leadOutreachPriority } from './outreach.ts'

Deno.test('lead outreach priority follows the qualification rules', () => {
  const cases: [string, 'high' | 'medium' | null][] = [
    ['', null],
    ['Cold - High Priority', null],
    ['Hot', 'high'],
    ['HIGH PRIORITY', 'high'],
    ['Warm', 'medium'],
    [' warm lead ', 'medium'],
    ['Medium', null],
  ]
  for (const [tag, priority] of cases) assertEquals(leadOutreachPriority(tag), priority, `leadOutreachPriority(${JSON.stringify(tag)})`)
})
