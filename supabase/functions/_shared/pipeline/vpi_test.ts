import { assertEquals } from '@std/assert'
import { calculateVPI, categoryScoresText, roundVPIScore, vpiLabel } from './vpi.ts'

Deno.test('VPI label bands', () => {
  const cases: [number, string][] = [
    [80.99, 'High'],
    [81, 'Excellent'],
    [61, 'High'],
    [41, 'Moderate'],
    [21, 'Low'],
    [20.99, 'Very Low'],
  ]
  for (const [score, label] of cases) assertEquals(vpiLabel(score), label, `vpiLabel(${score})`)
})

Deno.test('roundVPIScore matches decimal rounding of the stored float', () => {
  assertEquals(roundVPIScore(1.005), 1)
  assertEquals(roundVPIScore(2.675), 2.67)
  assertEquals(roundVPIScore(12.345), 12.35)
  assertEquals(roundVPIScore(0.125), 0.12)
})

Deno.test('calculateVPI uses active questions and caps each category', () => {
  const result = calculateVPI(
    [
      { id: 'inactive', name: 'Inactive', maxScore: 30, sortOrder: 0, active: false },
      { id: 'cat-b', name: 'B', maxScore: 100, sortOrder: 2, active: true },
      { id: 'cat-a', name: 'A', maxScore: 10, sortOrder: 1, active: true },
    ],
    [
      { id: 'q-a1', categoryId: 'cat-a', active: true },
      { id: 'q-a2', categoryId: 'cat-a', active: true },
      { id: 'q-disabled', categoryId: 'cat-a', active: false },
      { id: 'q-b', categoryId: 'cat-b', active: true },
    ],
    [
      { id: 'o-a1', questionId: 'q-a1', scoreValue: 7.125 },
      { id: 'o-a2', questionId: 'q-a2', scoreValue: 8 },
      { id: 'o-disabled', questionId: 'q-disabled', scoreValue: 100 },
      { id: 'o-b', questionId: 'q-b', scoreValue: 12.345 },
    ],
    [
      { question_id: 'q-a1', option_id: 'o-a1' },
      { question_id: 'q-a2', option_id: 'o-a2' },
      { question_id: 'q-disabled', option_id: 'o-disabled' },
      { question_id: 'q-b', option_id: 'o-b' },
    ],
  )
  assertEquals(result.total_score, 22.34)
  assertEquals(result.label, 'Low')
  assertEquals(result.category_scores, [
    { category_id: 'cat-a', category_name: 'A', max_score: 10, obtained_score: 10 },
    { category_id: 'cat-b', category_name: 'B', max_score: 100, obtained_score: 12.35 },
  ])
  assertEquals(categoryScoresText(result.category_scores), 'cat-a:10,cat-b:12.35')
})

Deno.test('calculateVPI rounds category display and total separately', () => {
  const result = calculateVPI(
    [
      { id: 'a', name: '', maxScore: 1, sortOrder: 1, active: true },
      { id: 'b', name: '', maxScore: 1, sortOrder: 2, active: true },
    ],
    [
      { id: 'qa', categoryId: 'a', active: true },
      { id: 'qb', categoryId: 'b', active: true },
    ],
    [
      { id: 'oa', questionId: 'qa', scoreValue: 0.004 },
      { id: 'ob', questionId: 'qb', scoreValue: 0.004 },
    ],
    [
      { question_id: 'qa', option_id: 'oa' },
      { question_id: 'qb', option_id: 'ob' },
    ],
  )
  assertEquals(result.total_score, 0.01)
  for (const category of result.category_scores) assertEquals(category.obtained_score, 0)
})
