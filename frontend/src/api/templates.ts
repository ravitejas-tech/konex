import { PAGE_SIZE } from '../lib/paging'
import type { Template } from '../types'
import { createRecord, deleteRecord, escapeLike, getRecord, listRecordPage, listRecords, orFilterValue, updateRecord } from './records'
import type { RecordPage } from './records'

export type TemplateInput = Pick<Template, 'name' | 'subject' | 'body_html' | 'body_text' | 'attachments'>

export function listTemplates({ page, search = '' }: { page: number; search?: string }): Promise<RecordPage<Template>> {
  const term = search.trim()
  const like = orFilterValue(`%${escapeLike(term)}%`)
  return listRecordPage<Template>('email_templates', {
    page,
    perPage: PAGE_SIZE,
    sort: '-updated',
    filter: term ? (q) => q.or(`name.ilike.${like},subject.ilike.${like}`) : undefined,
  })
}

export function listAllTemplates(): Promise<Template[]> {
  return listRecords<Template>('email_templates', { sort: 'name' })
}

export function getTemplate(id: string): Promise<Template> {
  return getRecord<Template>('email_templates', id)
}

export function createTemplate(input: TemplateInput, createdBy: string): Promise<Template> {
  return createRecord<Template>('email_templates', { ...input, created_by: createdBy })
}

export function updateTemplate(id: string, input: TemplateInput): Promise<Template> {
  return updateRecord<Template>('email_templates', id, { ...input })
}

export function deleteTemplate(id: string): Promise<void> {
  return deleteRecord('email_templates', id)
}

export function htmlToText(html: string): string {
  const doc = new DOMParser().parseFromString(html, 'text/html')
  doc.querySelectorAll('br').forEach((br) => br.replaceWith('\n'))
  doc.querySelectorAll('p, div, li, h1, h2, h3').forEach((block) => block.append('\n'))
  return (doc.body.textContent ?? '').replace(/\n{3,}/g, '\n\n').trim()
}

export const MERGE_FIELDS = ['name', 'company', 'email', 'phone', 'sender_name'] as const

export function personalise(text: string, values: Record<string, string>): string {
  const lookup = new Map(Object.entries(values).map(([key, value]) => [key.toLowerCase(), value]))
  return text.replace(/\{\s*(\w+)\s*\}/g, (match, key: string) => lookup.get(key.toLowerCase()) ?? match)
}
