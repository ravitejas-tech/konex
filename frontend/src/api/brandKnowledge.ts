import api from './client'
import { createRecord, deleteRecord, listRecords, updateRecord } from './records'

export const KNOWLEDGE_CATEGORIES = [
  { value: 'business', label: 'Business' },
  { value: 'offerings', label: 'Offerings' },
  { value: 'audience', label: 'Audience' },
  { value: 'positioning', label: 'Positioning' },
  { value: 'voice', label: 'Voice & tone' },
  { value: 'visual', label: 'Visual style' },
  { value: 'channels', label: 'Channels & CTAs' },
  { value: 'proof', label: 'Proof & clients' },
  { value: 'rules', label: 'Rules' },
  { value: 'learned', label: 'Learned' },
] as const

export type KnowledgeCategory = (typeof KNOWLEDGE_CATEGORIES)[number]['value']

/** Every AI flow reads all buckets; a bucket says which flow an entry was written for. */
export const KNOWLEDGE_BUCKETS = [
  { value: 'campaigns', label: 'Campaigns', description: 'Brand facts and lessons for campaign planning and social posts.', skillUse: 'campaign planning' },
  { value: 'email_templates', label: 'Email templates', description: 'How your company writes sales emails, and lessons from how templates performed.', skillUse: 'email drafting' },
] as const

export type KnowledgeBucket = (typeof KNOWLEDGE_BUCKETS)[number]['value']

/** Entries saved before buckets existed belong to the campaign bucket. */
export const bucketOf = (entry: Pick<BrandKnowledge, 'bucket'>): KnowledgeBucket => entry.bucket || 'campaigns'

export interface BrandKnowledge {
  id: string
  title: string
  category: KnowledgeCategory
  content: string
  source?: 'website' | 'manual' | 'learned'
  bucket?: KnowledgeBucket | ''
  is_active: boolean
  sort_order: number
}

export type BrandKnowledgeInput = Pick<BrandKnowledge, 'title' | 'category' | 'content' | 'is_active'> & { bucket: KnowledgeBucket }

export const listBrandKnowledge = () => listRecords<BrandKnowledge>('brand_knowledge', { sort: 'sort_order,created' })
export const createBrandKnowledge = (input: BrandKnowledgeInput, sort_order: number) =>
  createRecord<BrandKnowledge>('brand_knowledge', { ...input, source: 'manual', sort_order })
export const updateBrandKnowledge = (id: string, input: Partial<BrandKnowledgeInput>) =>
  updateRecord<BrandKnowledge>('brand_knowledge', id, input)
export const deleteBrandKnowledge = (id: string) => deleteRecord('brand_knowledge', id)

export interface SkillStatus {
  name: string
  bucket: KnowledgeBucket
  configured: boolean
  published: boolean
  up_to_date: boolean
  published_at?: string
  message?: string
}

/** Each bucket publishes its own Claude skill. */
export async function getSkillStatus(bucket: KnowledgeBucket): Promise<SkillStatus> {
  const { data } = await api.get<SkillStatus>('/knowledge/skill', { params: { bucket } })
  return data
}

export async function publishSkill(bucket: KnowledgeBucket): Promise<void> {
  await api.post('/knowledge/skill/publish', null, { params: { bucket } })
}
