import { type Db, sql } from '../db.ts'
import { BUCKETS, removeFiles, storedFileName, uploadFile } from '../storage.ts'
import { findGenerator } from './generators.ts'
import { HiggsfieldClient, type HiggsfieldResult, isTerminal, mediaContentType, outputExtension } from './higgsfield.ts'
import { truncateChars } from './text.ts'

const VISUAL_WAIT_LIMIT_MS = 15 * 60_000
const STORE_GIVE_UP_MS = 60 * 60_000
const IMAGE_OUTPUT_LIMIT = 30 << 20
const VIDEO_OUTPUT_LIMIT = 300 << 20
const CRON_WORK_MS = 60_000
const MAX_ERROR_CHARS = 2000

export const FAST_PATH_MS = 90_000

interface PendingGeneration {
  id: string
  post: string | null
  request_id: string
  submitted_at: Date
}

const errorText = (err: unknown) => (err instanceof Error ? err.message : String(err))
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

export async function claimPostForVisual(db: Db, postID: string): Promise<boolean> {
  const rows = await db`
    update public.social_posts set visual_status = 'generating', visual_error = ''
    where id = ${postID} and visual_status <> 'generating'
    returning id
  `
  return rows.length === 1
}

export async function releasePostVisual(db: Db, postID: string, message: string, requestID?: string): Promise<void> {
  const text = truncateChars(message, MAX_ERROR_CHARS)
  await db`
    update public.social_posts
    set visual_status = case when ${text} <> '' then 'failed' when visual <> '' or video <> '' then 'ready' else '' end,
        visual_error = ${text}
    where id = ${postID} ${requestID === undefined ? db`` : db`and visual_request_id = ${requestID}`}
  `
}

export async function setGenerationStatus(db: Db, requestID: string, status: string, message: string): Promise<void> {
  await db`
    update public.visual_generations
    set status = ${status}, error = ${truncateChars(message, MAX_ERROR_CHARS)}, lease_until = null
    where request_id = ${requestID}
  `
}

async function claimLease(generationID: string): Promise<PendingGeneration | null> {
  const rows = await sql<PendingGeneration[]>`
    update public.visual_generations
    set lease_until = now() + interval '7 minutes'
    where id = ${generationID} and status = 'queued' and request_id <> ''
      and (lease_until is null or lease_until < now())
    returning id, post, request_id, coalesce(submitted_at, updated) as submitted_at
  `
  return rows[0] ?? null
}

async function releaseLease(generationID: string): Promise<void> {
  await sql`update public.visual_generations set lease_until = null where id = ${generationID} and status = 'queued'`
}

async function fail(gen: PendingGeneration, status: string, message: string): Promise<void> {
  await setGenerationStatus(sql, gen.request_id, status, message)
  if (gen.post) await releasePostVisual(sql, gen.post, message, gen.request_id)
}

async function storeOutput(
  client: HiggsfieldClient,
  postID: string,
  field: 'visual' | 'video',
  url: string,
  limit: number,
): Promise<string> {
  const output = await client.openOutput(url, limit)
  const name = storedFileName(field + (field === 'video' ? '.mp4' : outputExtension(output.contentType)))
  try {
    await uploadFile(BUCKETS.socialPosts, `${postID}/${name}`, output.stream, mediaContentType(name))
  } catch (err) {
    console.error('Could not upload the generated visual', postID, errorText(err))
    throw new Error(output.failure() ?? 'The generated file could not be stored.')
  }
  return name
}

async function removeQuietly(paths: string[]): Promise<void> {
  try {
    await removeFiles(BUCKETS.socialPosts, paths)
  } catch (err) {
    console.warn('Could not remove stored visual files', paths, errorText(err))
  }
}

async function attachOutput(gen: PendingGeneration, postID: string, field: 'visual' | 'video', name: string): Promise<string | null> {
  return await sql.begin(async (tx) => {
    const rows = await tx<{ previous: string }[]>`
      update public.social_posts p
      set ${tx(field)} = ${name}, visual_status = 'ready', visual_error = '',
          status = case when p.status = 'approved' then 'in_review' else p.status end,
          approved_by = case when p.status = 'approved' then '' else p.approved_by end,
          approved_at = case when p.status = 'approved' then null else p.approved_at end
      from (select id, ${tx(field)} as previous from public.social_posts where id = ${postID} for update) old
      where p.id = old.id and p.visual_request_id = ${gen.request_id}
      returning old.previous
    `
    await setGenerationStatus(tx, gen.request_id, 'completed', '')
    return rows.length === 1 ? rows[0].previous : null
  })
}

async function settle(client: HiggsfieldClient, gen: PendingGeneration, result: HiggsfieldResult): Promise<void> {
  switch (result.status) {
    case 'nsfw':
      return await fail(gen, 'nsfw', "Higgsfield's content moderation rejected this. Try different direction (not charged).")
    case 'canceled':
      return await fail(gen, 'canceled', '')
    case 'failed':
      return await fail(gen, 'failed', 'Higgsfield could not generate this (not charged).')
  }
  const posts = gen.post
    ? await sql<{ id: string; visual_generator: string }[]>`
        select id, visual_generator from public.social_posts where id = ${gen.post} and visual_request_id = ${gen.request_id}
      `
    : []
  const post = posts[0]
  if (!post) return await setGenerationStatus(sql, gen.request_id, 'completed', '')
  if (Date.now() - gen.submitted_at.getTime() > STORE_GIVE_UP_MS) {
    return await fail(gen, 'completed', 'The generated file could not be stored.')
  }
  const isVideo = findGenerator(post.visual_generator)?.kind === 'video'
  const field = isVideo ? 'video' : 'visual'
  const outputURL = isVideo ? result.video.url : result.images[0]?.url ?? ''
  if (outputURL === '') return await fail(gen, 'completed', 'Higgsfield finished without returning a file.')

  let name: string
  try {
    name = await storeOutput(client, post.id, field, outputURL, isVideo ? VIDEO_OUTPUT_LIMIT : IMAGE_OUTPUT_LIMIT)
  } catch (err) {
    return await fail(gen, 'completed', errorText(err))
  }
  let previous: string | null
  try {
    previous = await attachOutput(gen, post.id, field, name)
  } catch (err) {
    console.error('Could not store the generated visual', post.id, errorText(err))
    await removeQuietly([`${post.id}/${name}`])
    return await fail(gen, 'completed', 'The generated file could not be stored.')
  }
  if (previous === null) await removeQuietly([`${post.id}/${name}`])
  else if (previous !== '' && previous !== name) await removeQuietly([`${post.id}/${previous}`])
  try {
    await client.deleteRequest(gen.request_id)
  } catch (err) {
    console.warn('Could not delete Higgsfield request data', gen.request_id, errorText(err))
  }
}

async function check(client: HiggsfieldClient, gen: PendingGeneration): Promise<boolean> {
  const timedOut = Date.now() - gen.submitted_at.getTime() > VISUAL_WAIT_LIMIT_MS
  let result: HiggsfieldResult
  try {
    result = await client.status(gen.request_id)
  } catch (err) {
    const message = errorText(err)
    if (message.includes('HTTP 401') || message.includes('HTTP 404')) {
      await fail(gen, 'failed', message)
      return true
    }
    if (timedOut) {
      await fail(gen, 'failed', 'timed out waiting for Higgsfield')
      return true
    }
    return false
  }
  if (!isTerminal(result)) {
    if (timedOut) await fail(gen, 'failed', 'timed out waiting for Higgsfield')
    return timedOut
  }
  await settle(client, gen, result)
  return true
}

async function checkWithLease(client: HiggsfieldClient, generationID: string): Promise<'settled' | 'pending' | 'busy'> {
  const gen = await claimLease(generationID)
  if (!gen) return 'busy'
  let settled = false
  try {
    settled = await check(client, gen)
  } finally {
    if (!settled) await releaseLease(generationID)
  }
  return settled ? 'settled' : 'pending'
}

export async function watchGeneration(client: HiggsfieldClient, generationID: string, budgetMs = FAST_PATH_MS): Promise<void> {
  const deadline = Date.now() + budgetMs
  let delay = 2_000
  for (;;) {
    if ((await checkWithLease(client, generationID)) !== 'pending') return
    const wait = delay + Math.floor(Math.random() * 500)
    if (Date.now() + wait > deadline) return
    await sleep(wait)
    delay = Math.min(delay * 1.5, 10_000)
  }
}

async function resubmitUnconfirmed(client: HiggsfieldClient): Promise<void> {
  const stuck = await sql<{ id: string; post: string | null; generator: string; params: { body?: Record<string, unknown> } | null }[]>`
    update public.visual_generations
    set lease_until = now() + interval '7 minutes'
    where id in (
      select id from public.visual_generations
      where status = 'queued' and request_id = '' and updated < now() - interval '5 minutes'
        and (lease_until is null or lease_until < now())
      for update skip locked
    )
    returning id, post, generator, params
  `
  for (const gen of stuck) {
    const generator = findGenerator(gen.generator)
    const body = gen.params?.body
    try {
      if (!gen.post) throw new Error('The post was deleted before Higgsfield accepted the request.')
      if (!generator || !body) throw new Error('The prepared request is unreadable.')
      const requestID = await client.submit(generator.endpoint, body, gen.id)
      await recordSubmission(gen.id, gen.post, requestID, String(body.prompt ?? ''), generator.key)
    } catch (err) {
      await sql`
        update public.visual_generations
        set status = 'failed', error = ${truncateChars(errorText(err), MAX_ERROR_CHARS)}, lease_until = null
        where id = ${gen.id}
      `
      if (gen.post) await releasePostVisual(sql, gen.post, '')
    }
  }
}

export async function recordSubmission(generationID: string, postID: string, requestID: string, prompt: string, generator: string) {
  await sql.begin(async (tx) => {
    await tx`
      update public.visual_generations set request_id = ${requestID}, submitted_at = now(), lease_until = null
      where id = ${generationID}
    `
    await tx`
      update public.social_posts set visual_request_id = ${requestID}, visual_prompt = ${prompt}, visual_generator = ${generator}
      where id = ${postID} and visual_status = 'generating'
    `
  })
}

async function releaseOrphanedPosts(): Promise<void> {
  await sql`
    update public.social_posts p
    set visual_status = case when p.visual <> '' or p.video <> '' then 'ready' else '' end, visual_error = ''
    where p.visual_status = 'generating' and p.updated < now() - interval '5 minutes'
      and not exists (
        select 1 from public.visual_generations g
        where g.post = p.id and g.status = 'queued' and (g.request_id = '' or g.request_id = p.visual_request_id)
      )
  `
}

export async function runVisualCron(): Promise<void> {
  const startedAt = Date.now()
  let client: HiggsfieldClient
  try {
    client = HiggsfieldClient.fromEnv()
  } catch (err) {
    const message = truncateChars(errorText(err), MAX_ERROR_CHARS)
    await sql`update public.social_posts set visual_status = 'failed', visual_error = ${message} where visual_status = 'generating'`
    return
  }
  await resubmitUnconfirmed(client)
  await releaseOrphanedPosts()
  const pending = await sql<{ id: string }[]>`
    select id from public.visual_generations
    where status = 'queued' and request_id <> '' and (lease_until is null or lease_until < now())
    order by submitted_at nulls first
  `
  for (const { id } of pending) {
    if (Date.now() - startedAt > CRON_WORK_MS) break
    try {
      await checkWithLease(client, id)
    } catch (err) {
      console.error('Visual generation check failed', id, errorText(err))
    }
  }
}
