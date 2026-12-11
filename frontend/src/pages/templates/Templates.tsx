import { useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { Mail, Plus, RotateCw, SearchX, TriangleAlert } from 'lucide-react'
import clsx from 'clsx'
import { Button, ButtonLink, EmptyState, IconBlob, PageHeader, Pagination, SearchField, Skeleton } from '../../components/ui'
import { listTemplates } from '../../api/templates'
import { apiMessage } from '../../lib/apiMessage'
import { parseDate, plural, shortDate } from '../../lib/format'
import { PAGE_SIZE, usePageParam } from '../../lib/paging'
import { useDebounced } from '../../lib/useDebounced'
import type { Template } from '../../types'

function editedLabel(value: string): string {
  const date = parseDate(value)
  if (!date) return ''
  const today = new Date()
  const yesterday = new Date()
  yesterday.setDate(today.getDate() - 1)
  if (date.toDateString() === today.toDateString()) return 'Edited today'
  if (date.toDateString() === yesterday.toDateString()) return 'Edited yesterday'
  return `Edited ${shortDate(value)}`
}

function TemplateCard({ template, from }: { template: Template; from: string }) {
  return (
    <Link
      to={`/templates/${template.id}`}
      state={{ from }}
      className="flex h-full gap-3 rounded-tile bg-card p-4 shadow-clay-sm transition hover:bg-secondary focus-ring"
    >
      <IconBlob icon={Mail} tone="butter" />
      <span className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="truncate text-base font-extrabold">{template.name}</span>
        <span className="truncate text-sm text-foreground">{template.subject}</span>
        {template.body_text && (
          <span className="hidden text-[13px] leading-snug text-muted-foreground md:line-clamp-2">{template.body_text}</span>
        )}
        <span className="text-xs font-semibold text-muted-foreground">
          {editedLabel(template.updated)}
          {template.attachments?.length ? ` · ${plural(template.attachments.length, 'file')} attached` : ''}
        </span>
      </span>
    </Link>
  )
}

export default function Templates() {
  const location = useLocation()
  const [page, setPage] = usePageParam()
  const [search, setSearch] = useState('')
  const term = useDebounced(search.trim())
  const from = `/templates${location.search}`

  const templates = useQuery({
    queryKey: ['templates', page, term],
    queryFn: () => listTemplates({ page, search: term }),
    placeholderData: keepPreviousData,
  })
  const firstPage = useQuery({ queryKey: ['templates', 1, ''], queryFn: () => listTemplates({ page: 1 }) })

  const data = templates.data
  useEffect(() => {
    if (!data || templates.isPlaceholderData) return
    if (data.items.length === 0 && data.totalItems > 0 && page > data.totalPages) setPage(data.totalPages)
  }, [data, templates.isPlaceholderData, page, setPage])

  const changeSearch = (next: string) => {
    setSearch(next)
    if (page > 1) setPage(1)
  }

  const changePage = (next: number) => {
    setPage(next)
    window.scrollTo({ top: 0 })
  }

  let body
  if (templates.isPending) {
    body = <Skeleton rows={4} height={96} />
  } else if (templates.isError && !data) {
    body = (
      <EmptyState
        icon={TriangleAlert}
        tone="rose"
        title="Couldn't load templates"
        body={apiMessage(templates.error, 'Check your connection and try again.')}
        action={
          <Button variant="secondary" icon={RotateCw} onClick={() => templates.refetch()} disabled={templates.isFetching}>
            {templates.isFetching ? 'Retrying…' : 'Retry'}
          </Button>
        }
      />
    )
  } else if (data && data.totalItems === 0 && term) {
    body = (
      <EmptyState
        icon={SearchX}
        tone="butter"
        title="No matching templates"
        body={`Nothing matches "${term}". Try another name or subject.`}
        action={<Button variant="secondary" onClick={() => changeSearch('')}>Clear search</Button>}
      />
    )
  } else if (data && data.totalItems === 0) {
    body = (
      <EmptyState
        icon={Mail}
        tone="butter"
        title="Write your first template"
        body="Save a subject and message you send often, then start any campaign from it."
        action={<ButtonLink to="/templates/new" icon={Plus}>New template</ButtonLink>}
      />
    )
  } else if (data) {
    body = (
      <div
        aria-busy={templates.isFetching}
        className={clsx('flex flex-col gap-4 transition-opacity md:gap-5', templates.isPlaceholderData && 'opacity-60')}
      >
        <ul className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
          {data.items.map((template) => (
            <li key={template.id}>
              <TemplateCard template={template} from={from} />
            </li>
          ))}
        </ul>
        <Pagination page={page} pageSize={PAGE_SIZE} total={data.totalItems} onPageChange={changePage} />
      </div>
    )
  }

  return (
    <>
      <PageHeader
        title="Templates"
        subtitle={firstPage.data ? plural(firstPage.data.totalItems, 'template') : undefined}
        actions={<ButtonLink to="/templates/new" icon={Plus}>New</ButtonLink>}
      />
      <SearchField value={search} onChange={changeSearch} placeholder="Search templates" label="Search templates" />
      {body}
    </>
  )
}
