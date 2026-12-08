import api from './client'
import { BUCKETS, removeRecordFiles, uploadRecordFile } from '../lib/supabase'
import { createRecord, deleteRecord, getRecord, listRecords, updateRecord } from './records'
import type { PostStatus } from '../lib/platforms'
import type { CalendarConfigItem, CalendarEntry, Campaign } from '../types'

export type PocketBaseCalendarConfig = Omit<CalendarConfigItem, 'id'> & { id: string }
export type PocketBaseMarketingCampaign = Omit<Campaign, 'id'> & { id: string }
export type PocketBaseCalendarEntry = Omit<CalendarEntry, 'id' | 'campaign_id'> & {
  id: string
  campaign_id?: string
}

interface CalendarEntryRecord extends Omit<PocketBaseCalendarEntry, 'platforms' | 'tags'> {
  platforms?: string
  tags?: string
  campaign?: string
  campaign_name?: string
}

export function calendarConfigCollection(type: 'formats' | 'pillars' | 'platforms' | 'tags'): string {
  return `calendar_${type}`
}

export async function listCalendarConfig(
  type: 'formats' | 'pillars' | 'platforms' | 'tags',
): Promise<PocketBaseCalendarConfig[]> {
  return listRecords<PocketBaseCalendarConfig>(calendarConfigCollection(type), { sort: 'sort_order,name' })
}

export async function createCalendarConfig(
  type: 'formats' | 'pillars' | 'platforms' | 'tags',
  name: string,
  slug: string,
  sort_order: number,
): Promise<PocketBaseCalendarConfig> {
  return createRecord<PocketBaseCalendarConfig>(calendarConfigCollection(type), {
    name,
    slug,
    is_active: true,
    sort_order,
  })
}

export async function updateCalendarConfig(
  type: 'formats' | 'pillars' | 'platforms' | 'tags',
  id: string | number,
  body: Partial<Pick<PocketBaseCalendarConfig, 'name' | 'is_active' | 'sort_order'>>,
): Promise<PocketBaseCalendarConfig> {
  return updateRecord<PocketBaseCalendarConfig>(calendarConfigCollection(type), id, body)
}

export function deleteCalendarConfig(
  type: 'formats' | 'pillars' | 'platforms' | 'tags',
  id: string | number,
): Promise<void> {
  return deleteRecord(calendarConfigCollection(type), id)
}

function splitSlugs(value?: string): string[] {
  return value?.split(',').map((item) => item.trim()).filter(Boolean) ?? []
}

function mapCalendarEntry(record: CalendarEntryRecord): PocketBaseCalendarEntry {
  const { campaign, platforms, tags, ...entry } = record
  return {
    ...entry,
    campaign_id: campaign || undefined,
    platforms: splitSlugs(platforms),
    tags: splitSlugs(tags),
  }
}

export async function listCalendarEntries(): Promise<PocketBaseCalendarEntry[]> {
  const [entries, campaigns] = await Promise.all([
    listRecords<CalendarEntryRecord>('calendar_entries', { sort: '-created' }),
    listRecords<PocketBaseMarketingCampaign>('marketing_campaigns', { sort: '-created' }),
  ])
  const campaignNames = new Map(campaigns.map((campaign) => [campaign.id, campaign.name]))
  return entries.map((entry) => {
    const mapped = mapCalendarEntry(entry)
    return {
      ...mapped,
      campaign_name: mapped.campaign_id ? campaignNames.get(mapped.campaign_id) : undefined,
    }
  })
}

export async function listMarketingCampaigns(): Promise<PocketBaseMarketingCampaign[]> {
  return listRecords<PocketBaseMarketingCampaign>('marketing_campaigns', { sort: '-created' })
}

export async function createCalendarEntry(body: Record<string, unknown>): Promise<PocketBaseCalendarEntry> {
  return mapCalendarEntry(await createRecord<CalendarEntryRecord>('calendar_entries', body))
}

export async function updateCalendarEntry(
  id: string | number,
  body: Record<string, unknown>,
): Promise<PocketBaseCalendarEntry> {
  return mapCalendarEntry(await updateRecord<CalendarEntryRecord>('calendar_entries', id, body))
}

export function deleteCalendarEntry(id: string | number): Promise<void> {
  return deleteRecord('calendar_entries', id)
}

export interface SocialPost {
  id: string
  entry: string
  campaign?: string
  platform: 'linkedin' | 'facebook' | 'instagram' | 'x'
  format: string
  copy: string
  visual_brief?: string
  hashtags?: string
  status: PostStatus
  approved_by?: string
  approved_at?: string
  review_note?: string
  publish_date?: string
  scheduled_at?: string
  published_at?: string
  published_url?: string
  published_by?: string
  visual?: string
  visual_prompt?: string
  visual_status?: '' | 'generating' | 'ready' | 'failed'
  visual_error?: string
  visual_generator?: string
  video?: string
  references?: string[]
  created?: string
  updated?: string
  expand?: {
    entry?: { id: string; title: string; publish_date?: string; description?: string; status: string; execution_notes?: string; ai_generated?: boolean }
    campaign?: { id: string; name: string }
  }
}

export function listSocialPosts(): Promise<SocialPost[]> {
  return listRecords<SocialPost>('social_posts', { sort: 'created' })
}

type SocialPostRow = Omit<SocialPost, 'expand'> & {
  expand_entry?: NonNullable<SocialPost['expand']>['entry'] | null
  expand_campaign?: NonNullable<SocialPost['expand']>['campaign'] | null
}

const ENTRY_EMBED = 'expand_entry:calendar_entries(id,title,publish_date,description,status,execution_notes,ai_generated)'
const CAMPAIGN_EMBED = 'expand_campaign:marketing_campaigns(id,name)'

function withExpand({ expand_entry, expand_campaign, ...post }: SocialPostRow): SocialPost {
  const expand: SocialPost['expand'] = {}
  if (expand_entry) expand.entry = expand_entry
  if (expand_campaign) expand.campaign = expand_campaign
  return { ...post, expand }
}

export async function getSocialPost(id: string): Promise<SocialPost> {
  return withExpand(await getRecord<SocialPostRow>('social_posts', id, `*,${ENTRY_EMBED},${CAMPAIGN_EMBED}`))
}

export async function listCampaignPosts(campaignId: string): Promise<SocialPost[]> {
  const rows = await listRecords<SocialPostRow>('social_posts', {
    select: `*,${ENTRY_EMBED}`,
    filter: (q) => q.eq('campaign', campaignId),
    sort: 'created',
  })
  return rows.map(withExpand)
}

/** The day a post shows on the calendar: its own date if it was moved, else its entry's. */
export function postDate(post: SocialPost, entryDate?: string): string | undefined {
  return post.publish_date || entryDate || undefined
}

export function deleteSocialPost(id: string): Promise<void> {
  return deleteRecord('social_posts', id)
}

export function updateSocialPost(
  id: string,
  body: Partial<Pick<SocialPost, 'copy' | 'visual_brief' | 'hashtags' | 'publish_date'>>,
): Promise<SocialPost> {
  return updateRecord<SocialPost>('social_posts', id, body)
}

export type PostAction = 'submit' | 'approve' | 'reject' | 'reopen' | 'schedule' | 'unschedule' | 'publish'

/** A post only changes stage through this endpoint, which records who did it. */
export async function reviewSocialPosts(payload: {
  entry_id?: string
  post_ids?: string[]
  action: PostAction
  note?: string
  scheduled_at?: string
  published_url?: string
}): Promise<void> {
  await api.post('/calendar/posts/review', payload)
}

export interface GeneratedPost {
  copy: string
  visual_brief: string
  hashtags: string
  summary: string
}

/** Drafts a new version of one post; nothing is saved until the user applies it. */
export async function generatePostContent(id: string, instruction: string): Promise<GeneratedPost> {
  const { data } = await api.post<GeneratedPost>(`/calendar/posts/${encodeURIComponent(id)}/generate`, { instruction }, { timeout: 180_000 })
  return data
}

export interface VisualGenerator {
  key: string
  label: string
  description: string
  kind: 'image' | 'video'
  formats: string[]
  tiers: boolean
  durations?: number[]
  resolutions?: string[]
  audio: boolean
  needs_start_image: boolean
  needs_reference: boolean
  max_images: number
  max_videos: number
}

export interface VisualOptions {
  generator: string
  tier?: 'draft' | 'final'
  duration?: number
  resolution?: string
  audio?: boolean
  use_brand_references: boolean
  use_current_visual: boolean
  instruction: string
}

export interface VisualBudget {
  monthly_limit: number
  max_request: number
  spent: number
  remaining: number
}

export interface PreparedVisual {
  generation_id: string
  usd: number
  summary: string
  prompt: string
  generator: string
  references: { images: number; videos: number }
  has_start_image: boolean
  budget: VisualBudget
}

export async function listVisualGenerators(): Promise<{ generators: VisualGenerator[]; defaults: Record<string, string> }> {
  const { data } = await api.get('/visuals/generators')
  return data
}

export async function getVisualBudget(): Promise<VisualBudget> {
  const { data } = await api.get<VisualBudget>('/visuals/budget')
  return data
}

const visualPath = (id: string, action: string) => `/calendar/posts/${encodeURIComponent(id)}/visual/${action}`

/** Writes the prompt, uploads references and gets Higgsfield's exact price. Nothing is spent. */
export async function prepareVisual(id: string, options: VisualOptions): Promise<PreparedVisual> {
  const { data } = await api.post<PreparedVisual>(visualPath(id, 'prepare'), options, { timeout: 300_000 })
  return data
}

/** Spends the quoted amount: checks the caps and starts the render. */
export async function confirmVisual(id: string, generationId: string, prompt: string): Promise<{ usd: number }> {
  const { data } = await api.post<{ usd: number }>(visualPath(id, 'confirm'), { generation_id: generationId, prompt }, { timeout: 120_000 })
  return data
}

export async function discardVisual(id: string, generationId: string): Promise<void> {
  await api.post(visualPath(id, 'discard'), { generation_id: generationId })
}

/** Cancels a render Higgsfield has not started yet; it is refunded. */
export async function cancelVisual(id: string): Promise<void> {
  await api.post(visualPath(id, 'cancel'))
}

const MAX_POST_REFERENCES = 12

export async function addPostReferences(id: string, files: File[]): Promise<SocialPost> {
  const current = await getRecord<Pick<SocialPost, 'references'>>('social_posts', id, 'references')
  const existing = current.references ?? []
  if (existing.length + files.length > MAX_POST_REFERENCES) {
    throw new Error(`A post can have at most ${MAX_POST_REFERENCES} references.`)
  }
  const uploaded: string[] = []
  try {
    for (const file of files) uploaded.push(await uploadRecordFile(BUCKETS.socialPosts, id, file))
    return await updateRecord<SocialPost>('social_posts', id, { references: [...existing, ...uploaded] })
  } catch (error) {
    await removeRecordFiles(BUCKETS.socialPosts, id, uploaded).catch(() => undefined)
    throw error
  }
}

export async function removePostReference(id: string, name: string): Promise<SocialPost> {
  const current = await getRecord<Pick<SocialPost, 'references'>>('social_posts', id, 'references')
  const post = await updateRecord<SocialPost>('social_posts', id, {
    references: (current.references ?? []).filter((ref) => ref !== name),
  })
  await removeRecordFiles(BUCKETS.socialPosts, id, [name]).catch(() => undefined)
  return post
}
