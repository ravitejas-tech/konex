import { type Context, Hono } from 'hono'
import { type AppEnv, assertAdmin, assertModule, type AuthUser, currentUser, hasModule, requireAuth } from '../../_shared/auth.ts'
import { findById, isUUID, type Row, sql, type Tx } from '../../_shared/db.ts'
import { nowPB, pbDate, str } from '../../_shared/format.ts'
import { ApiError, badRequest, forbidden, internal, notFound, readJSON } from '../../_shared/http.ts'
import { callLLM, type LLMConfig, loadAIConfig } from '../../_shared/llm.ts'
import { BUCKETS, removeFiles } from '../../_shared/storage.ts'
import { loadBrandKnowledge, loadBrandKnowledgeFor, MAX_AI_REQUEST_MS, runCampaignModel, runEmailModel } from '../../_shared/marketing/ai.ts'
import {
  calendarDraftMessages,
  calendarTarget,
  type CampaignDates,
  cleanCalendarEntries,
  decodeCalendarEntry,
  parseCalendarEntries,
  slugify,
} from '../../_shared/marketing/calendar.ts'
import { type Decoder, list, struct, text } from '../../_shared/marketing/decode.ts'
import { aiTemplateSenderName, decodeAITemplateRequest, type Personalization } from '../../_shared/marketing/email_template.ts'
import {
  cleanLearningEntry,
  decodeLearningEntry,
  type LearningEntry,
  type LearningKind,
  learningDraftMessages,
  MAX_LEARNINGS_PER_SAVE,
  parseLearningEntries,
} from '../../_shared/marketing/learnings.ts'
import { parsePostGeneration, postGenerationMessages } from '../../_shared/marketing/post_generation.ts'
import {
  allowedFrom,
  decodePostReviewRequest,
  isLiveURL,
  nextEntryStatus,
  noChangeMessage,
  parseDateTime,
  postActionChanges,
} from '../../_shared/marketing/review.ts'
import { buildSkillFiles, type KnowledgeSkill, skillForBucket, SKILLS_API_BASE, skillsAPIKey, uploadSkill } from '../../_shared/marketing/skills.ts'
import { campaignSuggestionMessages, type CampaignSuggestions, parseCampaignSuggestions } from '../../_shared/marketing/suggestions.ts'
import { byteLength, capitalize, errorMessage, firstNonEmpty, sortedKeys, truncateBytes } from '../../_shared/marketing/text.ts'
import { type CampaignChannel, PLATFORM_LABELS, parseWorkflowState } from '../../_shared/marketing/workflow.ts'

export const marketing = new Hono<AppEnv>({ strict: false })

const CAMPAIGN_BRIEF_FIELDS = ['name', 'description', 'start_date', 'end_date', 'objective', 'purpose', 'expected_outputs']
const SUGGEST_TIMEOUT_MS = 200_000
const CALENDAR_TIMEOUT_MS = 200_000
const POST_GENERATION_TIMEOUT_MS = 150_000
const LEARNING_DRAFT_TIMEOUT_MS = 90_000
const MAX_TEMPLATE_BODY_FOR_LEARNING = 12_000

async function readBody<T>(c: Context, limit: number, message: string, decode: Decoder<T>): Promise<T> {
  let body: unknown
  try {
    body = await readJSON<unknown>(c, limit)
  } catch (err) {
    if (err instanceof ApiError && err.status === 400) throw badRequest(message)
    throw err
  }
  try {
    return decode(body)
  } catch {
    throw badRequest(message)
  }
}

async function loadRecord(table: string, id: string, failure: string): Promise<Row | null> {
  try {
    return await findById(sql, table, id)
  } catch (err) {
    throw internal(failure, err)
  }
}

function pick(record: Row, fields: string[]): Record<string, string> {
  return Object.fromEntries(fields.map((field) => [field, str(record[field])]))
}

function campaignDates(campaign: Row): CampaignDates {
  return { start_date: str(campaign.start_date), end_date: str(campaign.end_date) }
}

function aiConfig(): { config: LLMConfig } | { message: string } {
  try {
    return { config: loadAIConfig() }
  } catch (err) {
    return { message: errorMessage(err) }
  }
}

// ---------------------------------------------------------------- email template generation

const PERSONALIZATION_SOURCES = [
  {
    key: 'lead',
    table: 'leads',
    module: 'leads',
    idField: 'lead_id',
    fields: ['name', 'company', 'industry', 'title', 'status', 'notes'],
  },
  {
    key: 'campaign',
    table: 'marketing_campaigns',
    module: 'campaigns',
    idField: 'campaign_id',
    fields: ['name', 'status', 'description', 'objective', 'purpose', 'expected_outputs'],
  },
] as const

marketing.post('/api/email-templates/generate', requireAuth, async (c) => {
  const user = currentUser(c)
  const input = await readBody(c, 1 << 20, 'Invalid template generation request.', decodeAITemplateRequest)
  if (input.prompt.trim() === '') throw badRequest('Prompt cannot be empty.')
  if (input.history.some((turn) => turn.role !== 'user' && turn.role !== 'assistant')) {
    throw badRequest('History roles must be user or assistant.')
  }

  const personalization: Personalization = {}
  for (const source of PERSONALIZATION_SOURCES) {
    const id = input[source.idField]
    if (id === '') continue
    if (!hasModule(user, source.module)) throw forbidden(`You cannot access the selected ${source.key}.`)
    const record = await loadRecord(source.table, id, `Could not load ${source.key} context.`)
    if (!record) throw notFound(`Selected ${source.key} not found.`)
    personalization[source.key] = pick(record, [...source.fields])
  }

  const ai = aiConfig()
  if ('message' in ai) return c.json({ message: ai.message }, 503)
  try {
    return c.json(await runEmailModel(ai.config, input, personalization, aiTemplateSenderName(user)))
  } catch (err) {
    console.error('AI template generation failed', ai.config.provider, errorMessage(err))
    return c.json({ message: 'AI template generation failed. Check the server provider configuration or try again later.' }, 502)
  }
})

// ---------------------------------------------------------------- campaign suggestions

const decodeSuggestionRequest = struct<{ campaign_id: string; feedback: string }>({ campaign_id: text, feedback: text })

// Keeps the latest suggestions in the campaign's workflow state so a reload resumes where the user
// left off. A failure is logged, not fatal: the user still gets the result.
async function saveCampaignSuggestions(campaignId: string, suggestions: CampaignSuggestions): Promise<void> {
  try {
    await sql`
      update public.marketing_campaigns
      set workflow = (case when jsonb_typeof(workflow) = 'object' then workflow else '{}'::jsonb end)
        || jsonb_build_object('suggestions', ${JSON.stringify(suggestions)}::jsonb)
      where id = ${campaignId}
    `
  } catch (err) {
    console.warn('Could not save campaign suggestions', campaignId, errorMessage(err))
  }
}

marketing.post('/api/campaigns/suggest', requireAuth, async (c) => {
  const user = currentUser(c)
  const input = await readBody(c, 1 << 16, 'Invalid campaign suggestion request.', decodeSuggestionRequest)
  if (!hasModule(user, 'campaigns')) throw forbidden('You cannot access campaigns.')
  const campaign = await loadRecord('marketing_campaigns', input.campaign_id, 'Could not load the campaign.')
  if (!campaign) throw notFound('Campaign not found.')
  const brief = pick(campaign, CAMPAIGN_BRIEF_FIELDS)

  const ai = aiConfig()
  if ('message' in ai) return c.json({ message: ai.message }, 503)
  try {
    const content = await runCampaignModel(
      ai.config,
      SUGGEST_TIMEOUT_MS,
      (useSkill, knowledge) => campaignSuggestionMessages(brief, input.feedback, knowledge, useSkill),
    )
    const result = parseCampaignSuggestions(content)
    await saveCampaignSuggestions(str(campaign.id), result)
    return c.json(result)
  } catch (err) {
    console.error('Campaign suggestion failed', ai.config.provider, errorMessage(err))
    return c.json({ message: 'AI suggestions failed. Check the server provider configuration or try again later.' }, 502)
  }
})

// ---------------------------------------------------------------- learnings

interface LearningSource {
  kind: LearningKind
  bucket: 'campaigns' | 'email_templates'
  linkField: 'campaign' | 'email_template'
  id: string
  brief: Record<string, string>
}

async function loadLearningRecord(user: AuthUser, module: string, table: string, kind: LearningKind, id: string): Promise<Row> {
  if (!hasModule(user, module)) throw forbidden(`You cannot access ${kind}s.`)
  const record = await loadRecord(table, id, `Could not load the ${kind}.`)
  if (!record) throw notFound(`${capitalize(kind)} not found.`)
  return record
}

async function campaignLearningSource(user: AuthUser, id: string): Promise<LearningSource> {
  const record = await loadLearningRecord(user, 'campaigns', 'marketing_campaigns', 'campaign', id)
  return {
    kind: 'campaign',
    bucket: 'campaigns',
    linkField: 'campaign',
    id: str(record.id),
    brief: pick(record, [...CAMPAIGN_BRIEF_FIELDS, 'status']),
  }
}

async function templateLearningSource(user: AuthUser, id: string): Promise<LearningSource> {
  const record = await loadLearningRecord(user, 'email_templates', 'email_templates', 'email template', id)
  // A long HTML template must not crowd out the user's account of how it went.
  const body = truncateBytes(firstNonEmpty(str(record.body_text).trim(), str(record.body_html)), MAX_TEMPLATE_BODY_FOR_LEARNING)
  return {
    kind: 'email template',
    bucket: 'email_templates',
    linkField: 'email_template',
    id: str(record.id),
    brief: { name: str(record.name), category: str(record.category), subject: str(record.subject), body },
  }
}

const decodeLearningDraftRequest = struct<{ campaign_id: string; template_id: string; outcome: string }>({
  campaign_id: text,
  template_id: text,
  outcome: text,
})

const decodeLearningSaveRequest = struct<{ campaign_id: string; template_id: string; entries: LearningEntry[] }>({
  campaign_id: text,
  template_id: text,
  entries: list(decodeLearningEntry),
})

// Turns a campaign or template and the user's account of how it went into proposed knowledge
// entries. Nothing is saved; the user reviews the drafts first.
async function draftLearnings(c: Context, outcome: string, load: () => Promise<LearningSource>) {
  if (byteLength(outcome.trim()) < 20) throw badRequest('Describe how it went (results, what worked, what did not).')
  const source = await load()
  const ai = aiConfig()
  if ('message' in ai) return c.json({ message: ai.message }, 503)
  try {
    const messages = learningDraftMessages(source.kind, source.brief, outcome, await loadBrandKnowledge())
    const content = await callLLM(ai.config, messages, LEARNING_DRAFT_TIMEOUT_MS)
    return c.json({ entries: parseLearningEntries(content) })
  } catch (err) {
    console.error('Learning draft failed', source.kind, ai.config.provider, errorMessage(err))
    return c.json({ message: 'Could not draft learnings. Check the server provider configuration or try again later.' }, 502)
  }
}

// Stores approved drafts as inactive "learned" entries in the source's bucket. They only reach
// future prompts once an admin switches them on in the knowledge base.
async function saveLearnings(c: Context, entries: LearningEntry[], load: () => Promise<LearningSource>) {
  const source = await load()
  if (entries.length === 0 || entries.length > MAX_LEARNINGS_PER_SAVE) throw badRequest('Send between 1 and 5 entries.')
  const rows = entries
    .map(cleanLearningEntry)
    .filter((entry): entry is LearningEntry => entry !== null)
    .map((entry) => ({
      title: entry.title,
      category: entry.category,
      content: entry.content,
      source: 'learned',
      bucket: source.bucket,
      is_active: false,
      sort_order: 1000,
      [source.linkField]: source.id,
    }))
  if (rows.length === 0) throw badRequest('None of the entries were valid.')
  try {
    await sql`insert into public.brand_knowledge ${sql(rows)}`
  } catch (err) {
    throw internal('Could not save the learnings.', err)
  }
  return c.json({ saved: rows.length })
}

marketing.post('/api/campaigns/learnings/draft', requireAuth, async (c) => {
  const user = currentUser(c)
  const input = await readBody(c, 1 << 17, 'Invalid learning request.', decodeLearningDraftRequest)
  return await draftLearnings(c, input.outcome, () => campaignLearningSource(user, input.campaign_id))
})

marketing.post('/api/campaigns/learnings/save', requireAuth, async (c) => {
  const user = currentUser(c)
  const input = await readBody(c, 1 << 17, 'Invalid learning request.', decodeLearningSaveRequest)
  return await saveLearnings(c, input.entries, () => campaignLearningSource(user, input.campaign_id))
})

marketing.post('/api/email-templates/learnings/draft', requireAuth, async (c) => {
  const user = currentUser(c)
  const input = await readBody(c, 1 << 17, 'Invalid learning request.', decodeLearningDraftRequest)
  return await draftLearnings(c, input.outcome, () => templateLearningSource(user, input.template_id))
})

marketing.post('/api/email-templates/learnings/save', requireAuth, async (c) => {
  const user = currentUser(c)
  const input = await readBody(c, 1 << 17, 'Invalid learning request.', decodeLearningSaveRequest)
  return await saveLearnings(c, input.entries, () => templateLearningSource(user, input.template_id))
})

// ---------------------------------------------------------------- Claude skills

function requestedSkill(c: Context): KnowledgeSkill {
  const skill = skillForBucket(firstNonEmpty(c.req.query('bucket') ?? '', 'campaigns'))
  if (!skill) throw badRequest('Unknown knowledge bucket.')
  return skill
}

async function findSkillRecord(name: string): Promise<Row | null> {
  try {
    const rows = await sql`select id, skill_id, content_hash, published_at from public.ai_skills where name = ${name}`
    return rows[0] ?? null
  } catch (err) {
    throw internal('Could not read skill status.', err)
  }
}

marketing.get('/api/knowledge/skill', requireAuth, async (c) => {
  assertAdmin(c.get('user'))
  const skill = requestedSkill(c)
  const built = await buildSkillFiles(skill, await loadBrandKnowledgeFor(skill.bucket)).catch(() => null)
  let keyError: string | null = null
  try {
    skillsAPIKey()
  } catch (err) {
    keyError = errorMessage(err)
  }
  const status: Record<string, unknown> = {
    name: skill.name,
    bucket: skill.bucket,
    configured: keyError === null,
    published: false,
    up_to_date: false,
  }
  if (keyError !== null) status.message = keyError
  const record = await findSkillRecord(skill.name)
  if (record) {
    status.published = true
    status.published_at = pbDate(record.published_at as Date | null)
    status.up_to_date = built !== null && record.content_hash === built.hash
  }
  return c.json(status)
})

// Uploads the bucket's skill to the Claude Skills API: a new skill the first time, a new version of
// the same skill afterwards, so the knowledge base re-syncs into it.
marketing.post('/api/knowledge/skill/publish', requireAuth, async (c) => {
  assertAdmin(c.get('user'))
  const skill = requestedSkill(c)
  let key: string
  try {
    key = skillsAPIKey()
  } catch (err) {
    return c.json({ message: errorMessage(err) }, 503)
  }
  let built: Awaited<ReturnType<typeof buildSkillFiles>>
  try {
    built = await buildSkillFiles(skill, await loadBrandKnowledgeFor(skill.bucket))
  } catch (err) {
    throw badRequest(errorMessage(err))
  }

  const existing = await findSkillRecord(skill.name)
  const endpoint = existing ? `${SKILLS_API_BASE}/${encodeURIComponent(str(existing.skill_id))}/versions` : SKILLS_API_BASE
  let result: { id: string; latest_version_id: string }
  try {
    result = await uploadSkill(endpoint, key, built.files, AbortSignal.timeout(MAX_AI_REQUEST_MS))
  } catch (err) {
    console.error('Skill publish failed', errorMessage(err))
    return c.json({ message: `Publishing the skill failed: ${errorMessage(err)}` }, 502)
  }

  const versionId = firstNonEmpty(result.latest_version_id, result.id)
  try {
    if (existing) {
      await sql`
        update public.ai_skills
        set version_id = ${versionId}, content_hash = ${built.hash}, published_at = now()
        where id = ${str(existing.id)}
      `
    } else {
      await sql`
        insert into public.ai_skills (name, skill_id, version_id, content_hash, published_at)
        values (${skill.name}, ${result.id}, ${versionId}, ${built.hash}, now())
      `
    }
  } catch (err) {
    throw internal('Skill was published but could not be recorded.', err)
  }
  return c.json({ published: true, up_to_date: true })
})

// ---------------------------------------------------------------- campaign calendar

const decodeCalendarRequest = struct({ campaign_id: text, feedback: text, entries: list(decodeCalendarEntry) })

async function loadCalendarCampaign(user: AuthUser, id: string) {
  if (!hasModule(user, 'campaigns') || !hasModule(user, 'calendar')) {
    throw forbidden('You need access to campaigns and the calendar.')
  }
  const campaign = await loadRecord('marketing_campaigns', id, 'Could not load the campaign.')
  if (!campaign) throw notFound('Campaign not found.')
  return { campaign, workflow: parseWorkflowState(campaign.workflow) }
}

marketing.post('/api/campaigns/calendar/draft', requireAuth, async (c) => {
  const user = currentUser(c)
  const input = await readBody(c, 1 << 16, 'Invalid calendar request.', decodeCalendarRequest)
  const { campaign, workflow } = await loadCalendarCampaign(user, input.campaign_id)
  if (workflow.channels.length === 0) throw badRequest('Choose the audience and channels first.')
  if (workflow.calendar) {
    return c.json({ message: 'This campaign already has calendar entries. Start over to generate new ones.' }, 409)
  }

  const brief = pick(campaign, CAMPAIGN_BRIEF_FIELDS)
  const dates = campaignDates(campaign)
  const target = calendarTarget(dates)
  const ai = aiConfig()
  if ('message' in ai) return c.json({ message: ai.message }, 503)
  try {
    const content = await runCampaignModel(
      ai.config,
      CALENDAR_TIMEOUT_MS,
      (useSkill, knowledge) => calendarDraftMessages(brief, workflow, input.feedback, target, knowledge, useSkill),
    )
    return c.json({ entries: parseCalendarEntries(content, workflow.channels, dates) })
  } catch (err) {
    console.error('Calendar draft failed', ai.config.provider, errorMessage(err))
    return c.json({ message: 'Could not draft the calendar. Try again, or check the server provider configuration.' }, 502)
  }
})

type CalendarConfigTable = 'calendar_platforms' | 'calendar_formats' | 'calendar_pillars'

// Returns the slug of a calendar config row, creating it when missing so generated entries show up
// with proper labels in the calendar filters.
async function ensureCalendarConfig(tx: Tx, table: CalendarConfigTable, name: string, order: number): Promise<string> {
  const slug = slugify(name)
  if (slug === '') return ''
  await tx`
    insert into ${tx(`public.${table}`)} (name, slug, is_active, sort_order)
    values (${name}, ${slug}, true, ${order})
    on conflict (slug) do nothing
  `
  return slug
}

function platformLabel(platform: string): string {
  return Object.hasOwn(PLATFORM_LABELS, platform) ? PLATFORM_LABELS[platform] : ''
}

marketing.post('/api/campaigns/calendar/save', requireAuth, async (c) => {
  const user = currentUser(c)
  const input = await readBody(c, 2 << 20, 'Invalid calendar request.', decodeCalendarRequest)
  const { campaign, workflow } = await loadCalendarCampaign(user, input.campaign_id)
  const conflict = () => c.json({ message: 'This campaign already has calendar entries.' }, 409)
  if (workflow.calendar) return conflict()
  const entries = cleanCalendarEntries(input.entries, workflow.channels, campaignDates(campaign))
  if (entries.length === 0) throw badRequest('There are no valid entries to add.')
  const campaignId = str(campaign.id)

  let created: { entries: number; posts: number } | null
  try {
    created = await sql.begin(async (tx) => {
      const [locked] = await tx`select workflow from public.marketing_campaigns where id = ${campaignId} for update`
      if (!locked || parseWorkflowState(locked.workflow).calendar) return null
      const entryIds: string[] = []
      let postCount = 0
      for (const [index, entry] of entries.entries()) {
        const platforms: string[] = []
        for (const post of entry.posts) {
          platforms.push(await ensureCalendarConfig(tx, 'calendar_platforms', platformLabel(post.platform), index))
          await ensureCalendarConfig(tx, 'calendar_formats', capitalize(post.format), index)
        }
        const pillar = await ensureCalendarConfig(tx, 'calendar_pillars', entry.pillar, index)
        const [row] = await tx<{ id: string }[]>`
          insert into public.calendar_entries ${tx({
            title: entry.title,
            description: entry.description,
            publish_date: entry.publish_date,
            content_format: slugify(entry.posts[0].format),
            status: 'in_progress',
            content_pillar: pillar,
            platforms: platforms.join(','),
            execution_notes: `Phase: ${entry.phase}`,
            progress: 0,
            campaign: campaignId,
            ai_generated: true,
            created_by: user.username,
          })}
          returning id
        `
        entryIds.push(row.id)
        for (const post of entry.posts) {
          await tx`
            insert into public.social_posts ${tx({
              entry: row.id,
              campaign: campaignId,
              platform: post.platform,
              format: post.format,
              copy: post.copy,
              visual_brief: post.visual_brief,
              hashtags: post.hashtags,
              status: 'in_review',
            })}
          `
          postCount++
        }
      }
      const calendar = { entry_ids: entryIds, post_count: postCount, created_at: nowPB() }
      await tx`
        update public.marketing_campaigns
        set workflow = (case when jsonb_typeof(workflow) = 'object' then workflow else '{}'::jsonb end)
          || jsonb_build_object('calendar', ${JSON.stringify(calendar)}::jsonb)
        where id = ${campaignId}
      `
      return { entries: entryIds.length, posts: postCount }
    })
  } catch (err) {
    console.error('Calendar save failed', campaignId, errorMessage(err))
    throw internal('Could not create the calendar entries.', err)
  }
  return created ? c.json(created) : conflict()
})

function storedPostFiles(posts: Row[]): string[] {
  return posts.flatMap((post) =>
    [str(post.visual), str(post.video), ...((post.references as string[] | null) ?? [])]
      .filter((name) => name !== '')
      .map((name) => `${str(post.id)}/${name}`)
  )
}

// Deletes the entries (and, by cascade, their posts) this workflow created.
marketing.post('/api/campaigns/calendar/reset', requireAuth, async (c) => {
  const user = currentUser(c)
  const input = await readBody(c, 1 << 16, 'Invalid calendar request.', decodeCalendarRequest)
  const { campaign, workflow } = await loadCalendarCampaign(user, input.campaign_id)
  if (!workflow.calendar) return c.json({ deleted: 0 })
  const entryIds = workflow.calendar.entry_ids.filter(isUUID)
  const campaignId = str(campaign.id)

  let result: { deleted: number; files: string[] }
  try {
    result = await sql.begin(async (tx) => {
      let deleted = 0
      let files: string[] = []
      if (entryIds.length > 0) {
        files = storedPostFiles(await tx`select id, visual, video, "references" from public.social_posts where entry in ${tx(entryIds)}`)
        deleted = (await tx`delete from public.calendar_entries where id in ${tx(entryIds)} returning id`).length
      }
      await tx`update public.marketing_campaigns set workflow = workflow - 'calendar' where id = ${campaignId}`
      return { deleted, files }
    })
  } catch (err) {
    throw internal('Could not start over.', err)
  }
  try {
    await removeFiles(BUCKETS.socialPosts, result.files)
  } catch (err) {
    console.warn('Could not delete the files of removed posts', campaignId, errorMessage(err))
  }
  return c.json({ deleted: result.deleted })
})

// ---------------------------------------------------------------- post review

interface ReviewPost {
  id: string
  entry: string
  status: string
  copy: string
}

async function loadReviewPosts(entryId: string, postIds: string[]): Promise<ReviewPost[]> {
  try {
    if (entryId !== '') {
      if (!isUUID(entryId)) return []
      return await sql<ReviewPost[]>`select id, entry, status, copy from public.social_posts where entry = ${entryId} order by created, id`
    }
    const ids = postIds.filter(isUUID)
    if (ids.length === 0) return []
    return await sql<ReviewPost[]>`select id, entry, status, copy from public.social_posts where id in ${sql(ids)} order by created, id`
  } catch (err) {
    throw internal('Could not load the posts.', err)
  }
}

async function syncEntryStatus(tx: Tx, entryId: string): Promise<void> {
  const [entry] = await tx<{ status: string }[]>`select status from public.calendar_entries where id = ${entryId}`
  if (!entry) return
  const posts = await tx<{ status: string }[]>`select status from public.social_posts where entry = ${entryId}`
  const next = nextEntryStatus(entry.status, posts.map((post) => post.status))
  if (next !== entry.status) await tx`update public.calendar_entries set status = ${next} where id = ${entryId}`
}

// The only way to move a post between stages, so every approval, schedule and publication carries
// the name of the human who made it.
marketing.post('/api/calendar/posts/review', requireAuth, async (c) => {
  const input = await readBody(c, 1 << 16, 'Invalid review request.', decodePostReviewRequest)
  const user = assertModule(c.get('user'), 'calendar')
  const from = allowedFrom(input.action)
  if (!from) throw badRequest('Unknown action.')
  const note = input.note.trim()
  if (input.action === 'reject' && note === '') throw badRequest('Say what needs to change.')
  let scheduledAt: Date | null = null
  if (input.action === 'schedule') {
    scheduledAt = parseDateTime(input.scheduled_at)
    if (!scheduledAt) throw badRequest('Pick a date and time to schedule the post.')
  }
  const publishedURL = input.published_url.trim()
  if (publishedURL !== '' && !isLiveURL(publishedURL)) throw badRequest('The live post link must be a full http(s) URL.')

  if (input.entry_id === '' && (input.post_ids.length === 0 || input.post_ids.length > 50)) {
    throw badRequest('Send an entry_id or up to 50 post_ids.')
  }
  const posts = await loadReviewPosts(input.entry_id, input.post_ids)
  if (posts.length === 0) throw notFound('No posts found.')

  let changed: number
  try {
    changed = await sql.begin(async (tx) => {
      const now = new Date()
      const entries = new Set<string>()
      let count = 0
      for (const post of posts) {
        if (!from.includes(post.status)) continue
        if ((input.action === 'approve' || input.action === 'submit') && post.copy.trim() === '') continue
        const changes = postActionChanges(input.action, user.username, note, scheduledAt, publishedURL, now)
        const updated = await tx`
          update public.social_posts set ${tx(changes)}
          where id = ${post.id} and status = ${post.status}
          returning id
        `
        if (updated.length === 0) continue
        entries.add(post.entry)
        count++
      }
      for (const entryId of entries) await syncEntryStatus(tx, entryId)
      return count
    })
  } catch (err) {
    throw internal('Could not save the review.', err)
  }
  if (changed === 0) return c.json({ message: noChangeMessage(input.action, posts) }, 409)
  return c.json({ updated: changed })
})

// ---------------------------------------------------------------- single post generation

function matchingChannel(channels: CampaignChannel[], platform: string): CampaignChannel | null {
  let match: CampaignChannel | null = null
  for (const channel of channels) if (channel.platform === platform) match = channel
  return match
}

// Drafts a new version of one post. Nothing is saved: the user reads the draft and applies it,
// which (for an approved post) sends it back for approval.
marketing.post('/api/calendar/posts/:id/generate', requireAuth, async (c) => {
  const input = await readBody(c, 1 << 16, 'Invalid generation request.', struct({ instruction: text }))
  assertModule(c.get('user'), 'calendar')
  const post = await loadRecord('social_posts', c.req.param('id'), 'Could not load the post.')
  if (!post) throw notFound('Post not found.')
  if (post.status === 'published') return c.json({ message: 'This post is already published.' }, 409)
  const entry = await loadRecord('calendar_entries', str(post.entry), "Could not load the post's calendar entry.")
  if (!entry) throw internal("Could not load the post's calendar entry.")

  const context: Record<string, unknown> = {
    entry: sortedKeys({
      title: str(entry.title),
      description: str(entry.description),
      publish_date: str(entry.publish_date),
      notes: str(entry.execution_notes),
    }),
    post: sortedKeys({
      platform: str(post.platform),
      format: str(post.format),
      current_copy: str(post.copy),
      visual_brief: str(post.visual_brief),
      hashtags: str(post.hashtags),
    }),
  }
  if (str(post.review_note) !== '') context.reviewer_feedback = str(post.review_note)
  const campaign = await findById(sql, 'marketing_campaigns', str(post.campaign)).catch(() => null)
  if (campaign) {
    context.campaign = sortedKeys(pick(campaign, ['name', 'objective', 'purpose', 'start_date', 'end_date']))
    const channel = matchingChannel(parseWorkflowState(campaign.workflow).channels, str(post.platform))
    if (channel) context.channel = channel
  }

  const ai = aiConfig()
  if ('message' in ai) return c.json({ message: ai.message }, 503)
  try {
    const content = await runCampaignModel(
      ai.config,
      POST_GENERATION_TIMEOUT_MS,
      (useSkill, knowledge) => postGenerationMessages(context, input.instruction, knowledge, useSkill),
    )
    return c.json(parsePostGeneration(content))
  } catch (err) {
    console.error('Post generation failed', str(post.id), errorMessage(err))
    return c.json({ message: 'Could not write the post. Try again, or check the server provider configuration.' }, 502)
  }
})
