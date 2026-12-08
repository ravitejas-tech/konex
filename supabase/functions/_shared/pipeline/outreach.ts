import { trimSpace } from './values.ts'

// Same rule as private.lead_outreach_priority, which the leads trigger uses.
export function leadOutreachPriority(tag: string): 'high' | 'medium' | null {
  const value = trimSpace(tag).toLowerCase()
  if (value === '' || value.includes('cold')) return null
  if (value.includes('hot') || value.includes('high') || value.includes('priority')) return 'high'
  if (value.includes('warm')) return 'medium'
  return null
}
