import api from './client'
import { createRecord, deleteRecord, listRecords, updateRecord } from './records'
import type {
  VPICategory, VPICategorySimple, VPIQuestion, VPIOption,
  VPIEvaluationRequest, VPIEvaluationResult,
  VPIAnswerIn,
} from '../types'

// ── Categories ────────────────────────────────────────────────────────────────

export const getVPICategories = (): Promise<VPICategory[]> =>
  Promise.all([
    listRecords<VPICategorySimple>('vpi_categories', { sort: 'sort_order' }),
    listRecords<VPIQuestion>('vpi_questions', { sort: 'sort_order' }),
    listRecords<VPIOption>('vpi_options', { sort: 'sort_order' }),
  ]).then(([categories, questions, options]) => categories.map(category => ({
    ...category,
    questions: questions
      .filter(question => question.category === category.id)
      .map(question => ({
        ...question,
        category_id: question.category,
        options: options
          .filter(option => option.question === question.id)
          .map(option => ({ ...option, question_id: option.question })),
      })),
  })))

export const createVPICategory = (data: {
  name: string; description?: string; max_score: number; sort_order?: number
}): Promise<VPICategorySimple> =>
  createRecord('vpi_categories', { ...data, is_active: true })

export const updateVPICategory = (id: string, data: Partial<{
  name: string; description: string; max_score: number; sort_order: number; is_active: boolean
}>): Promise<VPICategorySimple> =>
  updateRecord('vpi_categories', id, data)

export const deleteVPICategory = (id: string): Promise<void> =>
  deleteRecord('vpi_categories', id)

// ── Questions ─────────────────────────────────────────────────────────────────

export const createVPIQuestion = (catId: string, data: {
  text: string; sort_order?: number; options?: { label: string; score_value: number }[]
}): Promise<VPIQuestion> => {
  const { options = [], ...questionData } = data
  return createRecord<VPIQuestion>('vpi_questions', {
    ...questionData,
    category: catId,
    is_active: true,
  }).then(async question => {
    const createdOptions: VPIOption[] = []
    try {
      for (const [index, option] of options.entries()) {
        createdOptions.push(await createRecord<VPIOption>('vpi_options', {
          ...option,
          question: question.id,
          sort_order: index,
        }))
      }
      return { ...question, category_id: catId, options: createdOptions }
    } catch (error) {
      const cleanup = await Promise.allSettled([
        ...createdOptions.map(option => deleteRecord('vpi_options', option.id)),
        deleteRecord('vpi_questions', question.id),
      ])
      const cleanupErrors = cleanup
        .filter((result): result is PromiseRejectedResult => result.status === 'rejected')
        .map(result => String(result.reason))
      if (cleanupErrors.length > 0) {
        throw new Error(`Could not create all VPI options (${String(error)}); cleanup also failed: ${cleanupErrors.join('; ')}`)
      }
      throw error
    }
  })
}

export const updateVPIQuestion = (qId: string, data: Partial<{
  text: string; sort_order: number; is_active: boolean
}>) =>
  updateRecord('vpi_questions', qId, data)

export const deleteVPIQuestion = (qId: string): Promise<void> =>
  deleteRecord('vpi_questions', qId)

// ── Options ───────────────────────────────────────────────────────────────────

export const createVPIOption = (qId: string, data: {
  label: string; score_value: number; sort_order?: number
}) =>
  createRecord('vpi_options', { ...data, question: qId })

export const updateVPIOption = (optId: string, data: Partial<{
  label: string; score_value: number; sort_order: number
}>) =>
  updateRecord('vpi_options', optId, data)

export const deleteVPIOption = (optId: string): Promise<void> =>
  deleteRecord('vpi_options', optId)

// ── Lead Evaluation ───────────────────────────────────────────────────────────

export const submitVPIEvaluation = (leadId: string, req: VPIEvaluationRequest): Promise<VPIEvaluationResult> =>
  api.post(`/vpi/leads/${encodeURIComponent(leadId)}/evaluate`, req).then(r => r.data)

export const getLeadVPIScore = (leadId: string): Promise<VPIEvaluationResult> =>
  api.get(`/vpi/leads/${encodeURIComponent(leadId)}/score`).then(r => r.data)

export const getLeadVPIAnswers = (leadId: string): Promise<VPIAnswerIn[]> =>
  api.get(`/vpi/leads/${encodeURIComponent(leadId)}/answers`).then(r => r.data)
