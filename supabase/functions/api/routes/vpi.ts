import { type Context, Hono } from 'hono'
import { type AppEnv, assertModule, requireAuth } from '../../_shared/auth.ts'
import { type Db, findById, isUUID, type Row, sql } from '../../_shared/db.ts'
import { ApiError, badRequest, internal, notFound } from '../../_shared/http.ts'
import { asBody, bindArray, bindString } from '../../_shared/pipeline/bind.ts'
import { quote } from '../../_shared/pipeline/values.ts'
import { bindOrFail, readBody } from '../../_shared/pipeline/request.ts'
import {
  calculateVPI,
  categoryScoresText,
  type VPIAnswer,
  type VPIEvaluationResult,
} from '../../_shared/pipeline/vpi.ts'

type Ctx = Context<AppEnv>

export const vpi = new Hono<AppEnv>({ strict: false })

async function requireLead(leadId: string): Promise<void> {
  let lead: Row | null
  try {
    lead = await findById(sql, 'leads', leadId)
  } catch (err) {
    throw internal('Failed to find lead.', err)
  }
  if (!lead) throw notFound('Lead not found.')
}

async function storedAnswers(leadId: string): Promise<VPIAnswer[]> {
  if (!isUUID(leadId)) return []
  const rows = await sql<{ question: string | null; option: string | null }[]>`
    select question, "option" from public.lead_vpi_answers where lead = ${leadId} order by created, id
  `
  return rows.map((row) => ({ question_id: row.question ?? '', option_id: row.option ?? '' }))
}

async function buildVPIResult(db: Db, answers: VPIAnswer[]): Promise<VPIEvaluationResult> {
  const [categories, questions, options] = await Promise.all([
    db<{ id: string; name: string; max_score: number; sort_order: number; is_active: boolean }[]>`
      select id, "name", max_score, sort_order, is_active from public.vpi_categories order by created, id
    `,
    db<{ id: string; category: string | null; is_active: boolean }[]>`
      select id, category, is_active from public.vpi_questions order by created, id
    `,
    db<{ id: string; question: string | null; score_value: number }[]>`
      select id, question, score_value from public.vpi_options order by created, id
    `,
  ])
  return calculateVPI(
    categories.map((c) => ({ id: c.id, name: c.name, maxScore: c.max_score, sortOrder: Math.trunc(c.sort_order), active: c.is_active })),
    questions.map((q) => ({ id: q.id, categoryId: q.category ?? '', active: q.is_active })),
    options.map((o) => ({ id: o.id, questionId: o.question ?? '', scoreValue: o.score_value })),
    answers,
  )
}

function bindAnswers(value: unknown): VPIAnswer[] {
  return bindArray(asBody(value), 'answers').map((item) => {
    const answer = asBody(item)
    return { question_id: bindString(answer, 'question_id'), option_id: bindString(answer, 'option_id') }
  })
}

async function saveAnswer(tx: Db, leadId: string, answer: VPIAnswer): Promise<void> {
  if (answer.question_id === '' || answer.option_id === '') {
    throw badRequest('Each answer must include question_id and option_id.')
  }
  const question = await findById(tx, 'vpi_questions', answer.question_id)
  if (!question) throw badRequest(`Question ${quote(answer.question_id)} was not found.`)
  const option = await findById(tx, 'vpi_options', answer.option_id)
  if (!option) throw badRequest(`Option ${quote(answer.option_id)} was not found.`)
  if (option.question !== answer.question_id) {
    throw badRequest(`Option ${quote(answer.option_id)} does not belong to question ${quote(answer.question_id)}.`)
  }
  await tx`
    insert into public.lead_vpi_answers (lead, question, "option")
    values (${leadId}, ${answer.question_id}, ${answer.option_id})
    on conflict (lead, question) where lead is not null and question is not null
    do update set "option" = excluded."option"
  `
}

async function evaluateLeadVPI(c: Ctx) {
  assertModule(c.get('user'), 'leads')
  const leadId = c.req.param('leadId') ?? ''
  await requireLead(leadId)
  const message = 'Invalid VPI evaluation request.'
  const body = await readBody(c, message)
  const answers = bindOrFail(() => bindAnswers(body), message)

  try {
    const result = await sql.begin(async (tx) => {
      for (const answer of answers) await saveAnswer(tx, leadId, answer)
      const evaluation = await buildVPIResult(tx, answers)
      await tx`
        insert into public.lead_vpi_scores (lead, total_score, category_scores, evaluated_at)
        values (${leadId}, ${evaluation.total_score}, ${categoryScoresText(evaluation.category_scores)}, ${new Date().toISOString()})
        on conflict (lead) where lead is not null
        do update set total_score = excluded.total_score, category_scores = excluded.category_scores, evaluated_at = excluded.evaluated_at
      `
      return evaluation
    })
    return c.json(result)
  } catch (err) {
    if (err instanceof ApiError) throw err
    throw internal('Failed to evaluate VPI.', err)
  }
}

async function getLeadVPIScore(c: Ctx) {
  assertModule(c.get('user'), 'leads')
  const leadId = c.req.param('leadId') ?? ''
  await requireLead(leadId)
  let score: Row | undefined
  try {
    score = (await sql`select id from public.lead_vpi_scores where lead = ${leadId} limit 1`)[0]
  } catch (err) {
    throw internal('Failed to find VPI score.', err)
  }
  if (!score) throw notFound('No VPI evaluation found for this lead.')

  let answers: VPIAnswer[]
  try {
    answers = await storedAnswers(leadId)
  } catch (err) {
    throw internal('Failed to load VPI answers.', err)
  }
  try {
    return c.json(await buildVPIResult(sql, answers))
  } catch (err) {
    throw internal('Failed to reconstruct VPI score.', err)
  }
}

async function getLeadVPIAnswers(c: Ctx) {
  assertModule(c.get('user'), 'leads')
  try {
    return c.json(await storedAnswers(c.req.param('leadId') ?? ''))
  } catch (err) {
    throw internal('Failed to load VPI answers.', err)
  }
}

vpi.post('/api/vpi/leads/:leadId/evaluate', requireAuth, evaluateLeadVPI)
vpi.get('/api/vpi/leads/:leadId/score', requireAuth, getLeadVPIScore)
vpi.get('/api/vpi/leads/:leadId/answers', requireAuth, getLeadVPIAnswers)
