import { formatFixed, formatG } from './values.ts'

export interface VPIAnswer {
  question_id: string
  option_id: string
}

export interface VPICategory {
  id: string
  name: string
  maxScore: number
  sortOrder: number
  active: boolean
}

export interface VPIQuestion {
  id: string
  categoryId: string
  active: boolean
}

export interface VPIOption {
  id: string
  questionId: string
  scoreValue: number
}

export interface VPICategoryScore {
  category_id: string
  category_name: string
  max_score: number
  obtained_score: number
}

export interface VPIEvaluationResult {
  total_score: number
  label: string
  category_scores: VPICategoryScore[]
}

export function vpiLabel(score: number): string {
  if (score >= 81) return 'Excellent'
  if (score >= 61) return 'High'
  if (score >= 41) return 'Moderate'
  if (score >= 21) return 'Low'
  return 'Very Low'
}

export function roundVPIScore(score: number): number {
  return Number(formatFixed(score, 2))
}

export function calculateVPI(
  categories: VPICategory[],
  questions: VPIQuestion[],
  options: VPIOption[],
  answers: VPIAnswer[],
): VPIEvaluationResult {
  const optionScores = new Map(options.map((option) => [option.id, option.scoreValue]))
  const questionOptions = new Map(answers.map((answer) => [answer.question_id, answer.option_id]))
  const questionsByCategory = new Map<string, VPIQuestion[]>()
  for (const question of questions) {
    if (!question.active) continue
    const list = questionsByCategory.get(question.categoryId) ?? []
    list.push(question)
    questionsByCategory.set(question.categoryId, list)
  }

  const result: VPIEvaluationResult = { total_score: 0, label: '', category_scores: [] }
  const ordered = [...categories].sort((a, b) => a.sortOrder - b.sortOrder)
  for (const category of ordered) {
    if (!category.active) continue
    let raw = 0
    for (const question of questionsByCategory.get(category.id) ?? []) {
      const optionId = questionOptions.get(question.id)
      if (optionId !== undefined) raw += optionScores.get(optionId) ?? 0
    }
    const capped = Math.min(raw, category.maxScore)
    result.total_score += capped
    result.category_scores.push({
      category_id: category.id,
      category_name: category.name,
      max_score: category.maxScore,
      obtained_score: roundVPIScore(capped),
    })
  }
  result.total_score = roundVPIScore(result.total_score)
  result.label = vpiLabel(result.total_score)
  return result
}

export function categoryScoresText(scores: VPICategoryScore[]): string {
  return scores.map((score) => `${score.category_id}:${formatG(score.obtained_score)}`).join(',')
}
