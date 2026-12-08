import { type Context, Hono } from 'hono'
import type postgres from 'postgres'
import { type AppEnv, assertModule, currentUser, requireAuth } from '../../_shared/auth.ts'
import { requireCronSecret, runInBackground } from '../../_shared/cron.ts'
import { isUUID, sql } from '../../_shared/db.ts'
import { ApiError, badRequest, internal, notFound, readJSON } from '../../_shared/http.ts'
import { type LLMConfig, loadAIConfig } from '../../_shared/llm.ts'
import { capMessage, currentBudget, type VisualBudget } from '../../_shared/visuals/budget.ts'
import {
  defaultGenerator,
  findGenerator,
  generatorCatalog,
  normalizeOptions,
  offeredFor,
  parseVisualOptions,
  type VisualGenerator,
} from '../../_shared/visuals/generators.ts'
import { HiggsfieldClient } from '../../_shared/visuals/higgsfield.ts'
import { runCampaignModel } from '../../_shared/marketing/ai.ts'
import {
  parseVisualBrief,
  PLATFORM_LABELS,
  visualAspectRatio,
  type VisualContext,
  visualPromptMessages,
} from '../../_shared/visuals/prompt.ts'
import { gatherReferences } from '../../_shared/visuals/references.ts'
import { truncate } from '../../_shared/visuals/text.ts'
import {
  claimPostForVisual,
  recordSubmission,
  releasePostVisual,
  runVisualCron,
  setGenerationStatus,
  watchGeneration,
} from '../../_shared/visuals/worker.ts'

const BODY_LIMIT = 1 << 16
const PREPARED_LIFETIME_MS = 30 * 60_000
const BUDGET_LOCK_KEY = 'visual_budget'

interface VisualPost {
  id: string
  entry: string
  campaign: string | null
  platform: string
  format: string
  copy: string
  visual_brief: string
  status: string
  visual: string
  video: string
  visual_status: string
  visual_request_id: string
  references: string[]
}

interface Generation {
  id: string
  post: string | null
  generator: string
  params: { body?: Record<string, unknown>; summary?: string } | null
  estimate_usd: number
  status: string
  created: Date
}

const message = (c: Context, status: number, text: string) => c.json({ message: text }, status as 400)
const errorText = (err: unknown) => (err instanceof Error ? err.message : String(err))

async function readBody(c: Context, invalid: string): Promise<Record<string, unknown>> {
  let body: unknown
  try {
    body = await readJSON<unknown>(c, BODY_LIMIT)
  } catch (err) {
    if (err instanceof ApiError && err.status === 413) throw err
    throw badRequest(invalid)
  }
  if (body === null || typeof body !== 'object' || Array.isArray(body)) throw badRequest(invalid)
  return body as Record<string, unknown>
}

function stringField(body: Record<string, unknown>, key: string, invalid: string): string {
  const value = body[key]
  if (value === undefined || value === null) return ''
  if (typeof value !== 'string') throw badRequest(invalid)
  return value
}

async function loadVisualPost(c: Context<AppEnv>): Promise<VisualPost> {
  assertModule(c.get('user'), 'calendar')
  const id = c.req.param('id') ?? ''
  if (!isUUID(id)) throw notFound('Post not found.')
  let rows: VisualPost[]
  try {
    rows = await sql<VisualPost[]>`
      select id, entry, campaign, platform, format, copy, visual_brief, status, visual, video, visual_status, visual_request_id, "references"
      from public.social_posts where id = ${id}
    `
  } catch (err) {
    throw internal('Could not load the post.', err)
  }
  if (!rows[0]) throw notFound('Post not found.')
  return rows[0]
}

async function readBudget(): Promise<VisualBudget> {
  try {
    return await currentBudget(sql)
  } catch (err) {
    throw internal('Could not read the visual budget.', err)
  }
}

function higgsfieldOrNull(): { client: HiggsfieldClient | null; error: string } {
  try {
    return { client: HiggsfieldClient.fromEnv(), error: '' }
  } catch (err) {
    return { client: null, error: errorText(err) }
  }
}

async function visualContext(post: VisualPost): Promise<VisualContext> {
  const entries = await sql<{ title: string; description: string }[]>`
    select title, description from public.calendar_entries where id = ${post.entry}
  `.catch(() => [])
  const campaigns = post.campaign
    ? await sql<{ name: string; objective: string; purpose: string }[]>`
        select name, objective, purpose from public.marketing_campaigns where id = ${post.campaign}
      `.catch(() => [])
    : []
  const entry = entries[0]
  const campaign = campaigns[0]
  return {
    ...(entry ? { calendar_entry: { description: entry.description, title: entry.title } } : {}),
    ...(campaign ? { campaign: { name: campaign.name, objective: campaign.objective, purpose: campaign.purpose } } : {}),
    post: { copy: post.copy, format: post.format, platform: PLATFORM_LABELS[post.platform] ?? '', visual_brief: post.visual_brief },
  }
}

async function channelAudience(post: VisualPost): Promise<string> {
  if (!post.campaign) return ''
  const rows = await sql<{ workflow: unknown }[]>`select workflow from public.marketing_campaigns where id = ${post.campaign}`
    .catch(() => [])
  const channels = (rows[0]?.workflow as { channels?: unknown } | null | undefined)?.channels
  if (!Array.isArray(channels)) return ''
  for (const channel of channels) {
    if (channel?.platform === post.platform) return typeof channel.audience === 'string' ? channel.audience : ''
  }
  return ''
}

async function loadDesignSystem(): Promise<string> {
  const rows = await sql<{ design_md: string }[]>`select design_md from public.design_settings where name = 'default' limit 1`
    .catch(() => [])
  return rows[0]?.design_md ?? ''
}

async function writeBrief(config: LLMConfig, post: VisualPost, instruction: string, aspect: string, generator: VisualGenerator) {
  const context = await visualContext(post)
  const design = await loadDesignSystem()
  const content = await runCampaignModel(
    config,
    120_000,
    (useSkill, knowledge) => visualPromptMessages(context, design, instruction, aspect, generator, knowledge, useSkill),
  )
  return parseVisualBrief(content)
}

const asJSON = (value: unknown) => sql.json(value as postgres.JSONValue)

export const visuals = new Hono<AppEnv>({ strict: false })

visuals.get('/api/visuals/generators', requireAuth, (c) => {
  assertModule(c.get('user'), 'calendar')
  return c.json(generatorCatalog())
})

visuals.get('/api/visuals/budget', requireAuth, async (c) => {
  assertModule(c.get('user'), 'calendar')
  return c.json(await readBudget())
})

visuals.post('/api/calendar/posts/:id/visual/prepare', requireAuth, async (c) => {
  const options = parseVisualOptions(await readBody(c, 'Invalid visual request.'))
  if (!options) throw badRequest('Invalid visual request.')
  const post = await loadVisualPost(c)
  if (post.status === 'scheduled' || post.status === 'published') {
    return message(c, 409, 'Unschedule this post before changing its visual.')
  }
  if (post.visual_status === 'generating') return message(c, 409, 'A visual is already being generated for this post.')
  if (options.generator === '') options.generator = defaultGenerator(post.format)
  const generator = findGenerator(options.generator)
  if (!generator || !offeredFor(generator, post.format)) {
    throw badRequest(`That generator is not available for a ${post.format}.`)
  }
  const normalized = normalizeOptions(generator, options)
  const { client, error } = higgsfieldOrNull()
  if (!client) return message(c, 503, error)
  let config: LLMConfig
  try {
    config = loadAIConfig()
  } catch (err) {
    return message(c, 503, errorText(err))
  }

  const signal = AbortSignal.timeout(4 * 60_000)
  let refs
  try {
    refs = await gatherReferences(client, post, generator, normalized, signal)
  } catch (err) {
    return message(c, 502, 'Could not send the reference media to Higgsfield: ' + errorText(err))
  }
  if (generator.startImage && refs.start === '') {
    throw badRequest('This generator animates a start frame: generate an image visual first, or add a reference image.')
  }
  if (generator.needsRefs && refs.images.length + refs.videos.length === 0) {
    throw badRequest('This generator needs at least one reference image or video on the post.')
  }

  const aspect = visualAspectRatio(post.platform, post.format)
  let brief
  try {
    brief = await writeBrief(config, post, normalized.instruction, aspect, generator)
  } catch (err) {
    console.error('Visual prompt failed', post.id, errorText(err))
    return message(c, 502, 'Could not write the visual brief. Try again, or check the server AI configuration.')
  }

  const body = generator.build({
    prompt: brief.prompt,
    images: refs.images,
    videos: refs.videos,
    startImage: refs.start,
    aspect,
    audience: await channelAudience(post),
    options: normalized,
  })
  let usd: number
  try {
    usd = await client.estimate(generator.endpoint, body, signal)
  } catch (err) {
    return message(c, 502, 'Higgsfield could not price this request, so nothing was generated: ' + errorText(err))
  }
  let generationID: string
  try {
    const rows = await sql<{ id: string }[]>`
      insert into public.visual_generations (post, generator, params, estimate_usd, status, created_by)
      values (${post.id}, ${generator.key}, ${asJSON({ body, summary: brief.summary, options: normalized })}, ${usd},
        'prepared', ${currentUser(c).username})
      returning id
    `
    generationID = rows[0].id
  } catch (err) {
    throw internal('Could not record the prepared visual.', err)
  }
  const budget = await readBudget()
  return c.json({
    generation_id: generationID,
    usd,
    summary: brief.summary,
    prompt: brief.prompt,
    generator: generator.key,
    references: { images: refs.images.length, videos: refs.videos.length },
    has_start_image: refs.start !== '',
    budget,
  })
})

visuals.post('/api/calendar/posts/:id/visual/confirm', requireAuth, async (c) => {
  const input = await readBody(c, 'Invalid visual request.')
  const generationID = stringField(input, 'generation_id', 'Invalid visual request.')
  const editedPrompt = stringField(input, 'prompt', 'Invalid visual request.')
  const post = await loadVisualPost(c)
  const generations = isUUID(generationID)
    ? await sql<Generation[]>`
        select id, post, generator, params, estimate_usd, status, created from public.visual_generations where id = ${generationID}
      `
    : []
  const generation = generations[0]
  if (!generation || generation.post !== post.id) throw notFound('Prepared visual not found.')
  if (generation.status !== 'prepared') return message(c, 409, 'This visual was already sent or discarded.')
  if (Date.now() - generation.created.getTime() > PREPARED_LIFETIME_MS) {
    await sql`update public.visual_generations set status = 'discarded' where id = ${generation.id}`.catch(() => {})
    return message(c, 409, 'This price quote expired. Prepare the visual again.')
  }
  const generator = findGenerator(generation.generator)
  if (!generator) throw badRequest('Unknown generator.')
  const prepared = generation.params
  if (!prepared?.body || typeof prepared.body !== 'object') throw internal('The prepared request is unreadable.')
  const { client, error } = higgsfieldOrNull()
  if (!client) return message(c, 503, error)
  const signal = AbortSignal.timeout(90_000)

  let usd = generation.estimate_usd
  let params: unknown = null
  const prompt = truncate(editedPrompt.trim(), 5_000)
  if (prompt !== '' && prompt !== prepared.body.prompt) {
    prepared.body.prompt = prompt
    try {
      usd = await client.estimate(generator.endpoint, prepared.body, signal)
    } catch (err) {
      return message(c, 502, 'Higgsfield could not price the edited prompt: ' + errorText(err))
    }
    params = { body: prepared.body, summary: prepared.summary ?? '' }
  }

  const refusal = await reserveBudget(post.id, generation.id, usd, params)
  if (refusal) return message(c, refusal.status, refusal.message)

  let requestID: string
  try {
    requestID = await client.submit(generator.endpoint, prepared.body, generation.id, signal)
  } catch (err) {
    const reason = errorText(err)
    await sql`update public.visual_generations set status = 'failed', error = ${reason.slice(0, 2000)} where id = ${generation.id}`
      .catch((saveErr) => console.error('Could not record the failed visual request', saveErr))
    await releasePostVisual(sql, post.id, '').catch((saveErr) => console.error('Could not release the post', saveErr))
    console.error('Higgsfield submit failed', post.id, reason)
    return message(c, 502, 'Higgsfield did not accept the request: ' + reason)
  }
  try {
    await recordSubmission(generation.id, post.id, requestID, String(prepared.body.prompt ?? ''), generator.key)
  } catch (err) {
    console.error('Could not record the visual request', post.id, errorText(err))
  }
  runInBackground('visual generation', () => watchGeneration(client, generation.id))
  return c.json({ status: 'generating', usd }, 202)
})

class ConflictRollback extends Error {}

async function reserveBudget(postID: string, generationID: string, usd: number, params: unknown) {
  try {
    return await sql.begin(async (tx) => {
      await tx`select pg_advisory_xact_lock(hashtext(${BUDGET_LOCK_KEY}))`
      let budget: VisualBudget
      try {
        budget = await currentBudget(tx)
      } catch (err) {
        throw internal('Could not read the visual budget.', err)
      }
      const refusal = capMessage(usd, budget)
      if (refusal) return { status: 402, message: refusal }
      if (!(await claimPostForVisual(tx, postID))) return { status: 409, message: 'A visual is already being generated for this post.' }
      const queued = await tx`
        update public.visual_generations
        set status = 'queued', estimate_usd = ${usd}
          ${params === null ? tx`` : tx`, params = ${asJSON(params)}`}
        where id = ${generationID} and status = 'prepared'
        returning id
      `
      if (queued.length !== 1) throw new ConflictRollback()
      return null
    })
  } catch (err) {
    if (err instanceof ConflictRollback) return { status: 409, message: 'This visual was already sent or discarded.' }
    if (err instanceof ApiError) throw err
    throw internal('Could not reserve the visual budget.', err)
  }
}

visuals.post('/api/calendar/posts/:id/visual/discard', requireAuth, async (c) => {
  const input = await readBody(c, 'Invalid request.')
  const generationID = stringField(input, 'generation_id', 'Invalid request.')
  const post = await loadVisualPost(c)
  if (isUUID(generationID)) {
    await sql`
      update public.visual_generations set status = 'discarded'
      where id = ${generationID} and post = ${post.id} and status = 'prepared'
    `.catch((err) => console.error('Could not discard the prepared visual', err))
  }
  return c.body(null, 204)
})

visuals.post('/api/calendar/posts/:id/visual/cancel', requireAuth, async (c) => {
  const post = await loadVisualPost(c)
  const requestID = post.visual_request_id
  if (post.visual_status !== 'generating' || requestID === '') {
    return message(c, 409, 'Nothing is being generated for this post.')
  }
  const { client, error } = higgsfieldOrNull()
  if (!client) return message(c, 503, error)
  try {
    await client.cancel(requestID, AbortSignal.timeout(30_000))
  } catch {
    return message(c, 409, 'Higgsfield has already started rendering, so it can no longer be cancelled.')
  }
  await setGenerationStatus(sql, requestID, 'canceled', '')
  await releasePostVisual(sql, post.id, '')
  return c.json({ status: 'canceled' })
})

visuals.post('/api/internal/cron/visual-generations', requireCronSecret, (c) => {
  runInBackground('visual generations cron', runVisualCron)
  return c.json({ ok: true }, 202)
})
