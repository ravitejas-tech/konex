export interface KnowledgeRecord {
  title: string
  category: string
  content: string
  bucket: string
}

export const KNOWLEDGE_CATEGORIES = [
  'business',
  'offerings',
  'audience',
  'positioning',
  'voice',
  'visual',
  'channels',
  'proof',
  'rules',
  'learned',
]

export const KNOWLEDGE_BUCKETS = [
  { bucket: 'campaigns', title: 'Campaign knowledge' },
  { bucket: 'email_templates', title: 'Email template knowledge' },
]

// Renders active knowledge entries (already ordered by sort_order) as prompt text, one section per
// bucket. With a primary bucket, that bucket comes first and the others follow as background.
export function renderBrandKnowledge(records: KnowledgeRecord[], primary = ''): string {
  const buckets = [...KNOWLEDGE_BUCKETS].sort((a, b) => Number(b.bucket === primary) - Number(a.bucket === primary))
  let out = ''
  for (const { bucket, title } of buckets) {
    let section = ''
    for (const record of records) {
      // Entries saved before buckets existed belong to the campaign bucket.
      if (record.bucket === bucket || (record.bucket === '' && bucket === 'campaigns')) {
        section += `### ${record.title} (${record.category})\n${record.content}\n\n`
      }
    }
    if (section === '') continue
    const label = primary === '' ? title : `${title} (${bucket === primary ? 'primary' : 'background'})`
    out += `## ${label}\n\n${section}`
  }
  return out.trim()
}
