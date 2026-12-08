import { useRef, useState } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { Upload } from 'lucide-react'
import toast from 'react-hot-toast'
import {
  EMPTY_LEAD_FILTER, addFilteredLeadsToEmailList, addLeadsToEmailList, browseLeads, copyEmailListMembers, describeAdd,
  getLeadFilterOptions, importCsvIntoEmailList, pasteEmailsIntoEmailList,
  type EmailList, type LeadFilter, type LeadFilterOptions, type PasteResult,
} from '../api/emailLists'
import { apiMessage } from '../lib/apiMessage'
import { confirmToast } from '../lib/confirmToast'

type Tab = 'leads' | 'paste' | 'csv' | 'copy'

const TABS: { id: Tab; label: string }[] = [
  { id: 'leads', label: 'From lead base' },
  { id: 'paste', label: 'Paste emails' },
  { id: 'csv', label: 'Upload CSV' },
  { id: 'copy', label: 'Copy a list' },
]

const FILTERS: { key: Exclude<keyof LeadFilter, 'q'>; label: string; options: keyof LeadFilterOptions }[] = [
  { key: 'status', label: 'Status', options: 'statuses' },
  { key: 'industry', label: 'Industry', options: 'industries' },
  { key: 'country', label: 'Country', options: 'countries' },
  { key: 'category', label: 'Category', options: 'categories' },
  { key: 'source', label: 'Source', options: 'sources' },
  { key: 'tag', label: 'Tag', options: 'tags' },
]

/** Ways to fill a list, from a few clicks to thousands of leads at once. */
export default function EmailListAddLeads({ list, otherLists, onChanged }: {
  list: EmailList
  otherLists: EmailList[]
  onChanged: () => void
}) {
  const [tab, setTab] = useState<Tab>('leads')
  return (
    <section className="surface">
      <div className="flex border-b border-border px-2" role="tablist" aria-label="Ways to add leads">
        {TABS.map((t) => (
          <button
            key={t.id} role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)}
            className={`-mb-px border-b-2 px-4 py-3 text-sm font-medium transition-colors ${
              tab === t.id ? 'border-primary text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground'
            }`}
          >{t.label}</button>
        ))}
      </div>
      <div className="p-5">
        {tab === 'leads' && <FromLeadBase list={list} onChanged={onChanged} />}
        {tab === 'paste' && <PasteEmails list={list} onChanged={onChanged} />}
        {tab === 'csv' && <UploadCsv list={list} onChanged={onChanged} />}
        {tab === 'copy' && <CopyList list={list} otherLists={otherLists} onChanged={onChanged} />}
      </div>
    </section>
  )
}

function FromLeadBase({ list, onChanged }: { list: EmailList; onChanged: () => void }) {
  const [filter, setFilter] = useState<LeadFilter>(EMPTY_LEAD_FILTER)
  const [page, setPage] = useState(1)
  const [selected, setSelected] = useState<Set<string>>(new Set())

  const { data: options } = useQuery({ queryKey: ['email-list-lead-filters'], queryFn: getLeadFilterOptions, staleTime: 60_000 })
  const key = ['email-list-browse', list.id, filter, page]
  const { data, isLoading, refetch } = useQuery({
    queryKey: key,
    queryFn: () => browseLeads(list.id, filter, page),
    placeholderData: (previous) => previous,
  })

  const change = (patch: Partial<LeadFilter>) => { setFilter({ ...filter, ...patch }); setPage(1); setSelected(new Set()) }
  const done = (message: string) => { toast.success(message); setSelected(new Set()); onChanged(); refetch() }

  const addSelected = useMutation({
    mutationFn: () => addLeadsToEmailList(list.id, [...selected]),
    onSuccess: (r) => done(describeAdd(r)),
    onError: (error) => toast.error(apiMessage(error, 'Could not add the leads')),
  })
  const addAll = useMutation({
    mutationFn: () => addFilteredLeadsToEmailList(list.id, filter),
    onSuccess: (r) => done(describeAdd(r)),
    onError: (error) => toast.error(apiMessage(error, 'Could not add the leads')),
  })

  const items = data?.items ?? []
  const selectable = items.filter((l) => l.listable && !l.in_list)
  const allOnPageSelected = selectable.length > 0 && selectable.every((l) => selected.has(l.lead_id))
  const togglePage = () => {
    const next = new Set(selected)
    selectable.forEach((l) => (allOnPageSelected ? next.delete(l.lead_id) : next.add(l.lead_id)))
    setSelected(next)
  }
  const totalPages = data ? Math.max(1, Math.ceil(data.total / data.per_page)) : 1
  const addable = data?.addable ?? 0
  const filtered = Object.values(filter).some(Boolean)
  const select = 'input !py-1.5 text-xs'

  return (
    <div className="space-y-4">
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        <input
          value={filter.q} onChange={(e) => change({ q: e.target.value })} aria-label="Search leads"
          placeholder="Search name, email or company" className={`${select} sm:col-span-2 lg:col-span-2`}
        />
        {FILTERS.map((f) => (
          <select key={f.key} value={filter[f.key]} onChange={(e) => change({ [f.key]: e.target.value })} aria-label={f.label} className={select}>
            <option value="">{f.label}: any</option>
            {(options?.[f.options] ?? []).map((v) => <option key={v} value={v}>{v}</option>)}
          </select>
        ))}
        {filtered && (
          <button type="button" onClick={() => { setFilter(EMPTY_LEAD_FILTER); setPage(1); setSelected(new Set()) }} className="text-xs text-primary hover:underline text-left">
            Clear filters
          </button>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-muted/50 px-4 py-3">
        <p className="text-sm">
          <strong>{(data?.total ?? 0).toLocaleString()}</strong> lead{data?.total === 1 ? '' : 's'} {filtered ? 'match' : 'in your lead base'}
          {' · '}<strong>{addable.toLocaleString()}</strong> can be added
          <span className="text-muted-foreground"> (not already in the list, with an email, not unsubscribed)</span>
        </p>
        <button
          type="button" disabled={addable === 0 || addAll.isPending}
          onClick={() => addable > 100
            ? confirmToast({ message: `Add ${addable.toLocaleString()} leads to "${list.name}"?`, confirmText: 'Add all', variant: 'info', onConfirm: () => addAll.mutate() })
            : addAll.mutate()}
          className="button-primary rounded-md px-4 py-2 text-sm font-medium disabled:opacity-50"
        >
          {addAll.isPending ? 'Adding…' : `Add all ${addable.toLocaleString()}`}
        </button>
      </div>

      {isLoading ? (
        <p className="py-8 text-center text-sm text-muted-foreground">Loading…</p>
      ) : items.length === 0 ? (
        <p className="py-8 text-center text-sm text-muted-foreground">No leads match these filters.</p>
      ) : (
        <div className="border border-border rounded-lg overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-muted text-xs text-muted-foreground">
              <tr>
                <th className="w-10 px-3 py-2"><input type="checkbox" checked={allOnPageSelected} onChange={togglePage} disabled={selectable.length === 0} aria-label="Select all on this page" /></th>
                <th className="px-3 py-2 text-left font-medium">Name</th>
                <th className="px-3 py-2 text-left font-medium">Email</th>
                <th className="px-3 py-2 text-left font-medium">Company</th>
                <th className="px-3 py-2 text-left font-medium">Industry</th>
                <th className="px-3 py-2 text-left font-medium">Country</th>
                <th className="px-3 py-2 text-left font-medium">Status</th>
              </tr>
            </thead>
            <tbody>
              {items.map((l) => {
                const disabled = l.in_list || !l.listable
                return (
                  <tr key={l.lead_id} className={`border-t border-border ${disabled ? 'opacity-55' : ''}`}>
                    <td className="px-3 py-2">
                      <input
                        type="checkbox" disabled={disabled} checked={selected.has(l.lead_id)} aria-label={`Select ${l.name}`}
                        onChange={() => { const next = new Set(selected); next.has(l.lead_id) ? next.delete(l.lead_id) : next.add(l.lead_id); setSelected(next) }}
                      />
                    </td>
                    <td className="px-3 py-2 font-medium">{l.name}</td>
                    <td className="px-3 py-2">{l.email || <span className="text-muted-foreground">no email</span>}</td>
                    <td className="px-3 py-2 text-muted-foreground">{l.company || '—'}</td>
                    <td className="px-3 py-2 text-muted-foreground">{l.industry || '—'}</td>
                    <td className="px-3 py-2 text-muted-foreground">{l.country || '—'}</td>
                    <td className="px-3 py-2 text-muted-foreground">
                      {l.in_list ? <span className="text-primary">in list</span> : l.status}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-muted-foreground">
        <button
          type="button" disabled={selected.size === 0 || addSelected.isPending} onClick={() => addSelected.mutate()}
          className="button-secondary rounded-md px-3 py-2 text-xs font-medium disabled:opacity-50"
        >
          {addSelected.isPending ? 'Adding…' : `Add ${selected.size} selected`}
        </button>
        <div className="flex items-center gap-2">
          <button type="button" disabled={page <= 1} onClick={() => setPage(page - 1)} className="button-secondary rounded-md px-3 py-1.5 disabled:opacity-50">Previous</button>
          <span>Page {page} of {totalPages}</span>
          <button type="button" disabled={page >= totalPages} onClick={() => setPage(page + 1)} className="button-secondary rounded-md px-3 py-1.5 disabled:opacity-50">Next</button>
        </div>
      </div>
    </div>
  )
}

function PasteEmails({ list, onChanged }: { list: EmailList; onChanged: () => void }) {
  const [text, setText] = useState('')
  const [createMissing, setCreateMissing] = useState(false)
  const [result, setResult] = useState<PasteResult | null>(null)
  const paste = useMutation({
    mutationFn: () => pasteEmailsIntoEmailList(list.id, text, createMissing),
    onSuccess: (r) => { setResult(r); setText(''); onChanged(); toast.success(describeAdd(r)) },
    onError: (error) => toast.error(apiMessage(error, 'Could not add the addresses')),
  })

  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">
        Paste email addresses from a spreadsheet or an email: one per line, or separated by commas, spaces or semicolons. Up to 20,000 at a time.
      </p>
      <textarea
        value={text} onChange={(e) => setText(e.target.value)} rows={10} aria-label="Email addresses"
        placeholder={'ada@example.com\ngrace@example.com\nLinus <linus@example.com>'} className="input resize-y font-mono text-xs"
      />
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={createMissing} onChange={(e) => setCreateMissing(e.target.checked)} />
        Create a lead for addresses that are not in your lead base yet
      </label>
      <div className="flex items-center gap-3">
        <button
          type="button" disabled={!text.trim() || paste.isPending} onClick={() => paste.mutate()}
          className="button-primary rounded-md px-4 py-2 text-sm font-medium disabled:opacity-50"
        >{paste.isPending ? 'Adding…' : 'Add to list'}</button>
      </div>
      {result && result.not_found > 0 && (
        <div className="rounded-lg border border-border p-3 text-xs">
          <p className="font-medium">{result.not_found} address{result.not_found === 1 ? ' is' : 'es are'} not in your lead base and were not added.</p>
          <p className="text-muted-foreground mt-1 break-all">
            {result.not_found_sample.join(', ')}{result.not_found > result.not_found_sample.length ? ', …' : ''}
          </p>
          <p className="text-muted-foreground mt-1">Tick the box above and paste them again to create leads for them.</p>
        </div>
      )}
    </div>
  )
}

function UploadCsv({ list, onChanged }: { list: EmailList; onChanged: () => void }) {
  const fileRef = useRef<HTMLInputElement>(null)
  const upload = useMutation({
    mutationFn: (file: File) => importCsvIntoEmailList(list.id, file),
    onSuccess: (r) => { onChanged(); toast.success(describeAdd(r) + (r.skipped ? `, ${r.skipped} invalid rows skipped` : '')) },
    onError: (error) => toast.error(apiMessage(error, 'Could not import the CSV')),
  })
  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">
        Upload a CSV with <code className="bg-muted px-1 rounded">name</code> and <code className="bg-muted px-1 rounded">email</code> columns, and
        optionally <code className="bg-muted px-1 rounded">company</code>. Addresses that are not leads yet become leads.
      </p>
      <button
        type="button" onClick={() => fileRef.current?.click()} disabled={upload.isPending}
        className="w-full border-2 border-dashed border-border rounded-xl p-10 text-center hover:border-primary transition-colors disabled:opacity-60"
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f) upload.mutate(f) }}
      >
        <Upload size={20} className="mx-auto text-muted-foreground mb-2" />
        <span className="text-sm text-muted-foreground">{upload.isPending ? 'Importing…' : 'Click or drag & drop a CSV file'}</span>
      </button>
      <input ref={fileRef} type="file" accept=".csv" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) upload.mutate(f); e.target.value = '' }} />
    </div>
  )
}

function CopyList({ list, otherLists, onChanged }: { list: EmailList; otherLists: EmailList[]; onChanged: () => void }) {
  const [sourceId, setSourceId] = useState('')
  const copy = useMutation({
    mutationFn: () => copyEmailListMembers(list.id, sourceId),
    onSuccess: (r) => { onChanged(); toast.success(describeAdd(r)) },
    onError: (error) => toast.error(apiMessage(error, 'Could not copy the list')),
  })
  return (
    <div className="space-y-3 max-w-xl">
      <p className="text-sm text-muted-foreground">Add everyone from another list. Leads already in this list are not added twice.</p>
      {otherLists.length === 0 ? (
        <p className="text-sm text-muted-foreground">There are no other lists to copy from.</p>
      ) : (
        <div className="flex items-center gap-3">
          <select value={sourceId} onChange={(e) => setSourceId(e.target.value)} className="input" aria-label="List to copy from">
            <option value="">-- Select a list --</option>
            {otherLists.map((l) => <option key={l.id} value={l.id}>{l.name} ({l.member_count})</option>)}
          </select>
          <button
            type="button" disabled={!sourceId || copy.isPending} onClick={() => copy.mutate()}
            className="button-primary shrink-0 rounded-md px-4 py-2 text-sm font-medium disabled:opacity-50"
          >{copy.isPending ? 'Copying…' : 'Copy members'}</button>
        </div>
      )}
    </div>
  )
}
