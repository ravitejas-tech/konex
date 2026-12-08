import { useState } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { Search } from 'lucide-react'
import toast from 'react-hot-toast'
import { listEmailListMembers, removeEmailListMembers, type EmailList } from '../api/emailLists'
import { apiMessage } from '../lib/apiMessage'
import { confirmToast } from '../lib/confirmToast'

/** The leads in a list, with bulk removal. */
export default function EmailListMembers({ list, onChanged }: { list: EmailList; onChanged: () => void }) {
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const [selected, setSelected] = useState<Set<string>>(new Set())

  const { data, isLoading, refetch } = useQuery({
    queryKey: ['email-list-members', list.id, search, page],
    queryFn: () => listEmailListMembers(list.id, search.trim(), page),
    placeholderData: (previous) => previous,
  })
  const remove = useMutation({
    mutationFn: (target: { leadIds: string[] } | { all: true }) => removeEmailListMembers(list.id, target),
    onSuccess: (removed) => { setSelected(new Set()); setPage(1); onChanged(); refetch(); toast.success(`${removed} removed`) },
    onError: (error) => toast.error(apiMessage(error, 'Could not remove the leads')),
  })

  const items = data?.items ?? []
  const allSelected = items.length > 0 && items.every((m) => selected.has(m.lead_id))
  const totalPages = data ? Math.max(1, Math.ceil(data.total / data.per_page)) : 1
  const toggle = (id: string) => { const next = new Set(selected); next.has(id) ? next.delete(id) : next.add(id); setSelected(next) }

  return (
    <section className="surface">
      <div className="flex flex-wrap items-center justify-between gap-3 p-5 border-b border-border">
        <h3 className="text-sm font-semibold">Members <span className="text-muted-foreground font-normal">({list.member_count.toLocaleString()})</span></h3>
        <div className="flex items-center gap-2">
          <button
            type="button" disabled={selected.size === 0 || remove.isPending}
            onClick={() => remove.mutate({ leadIds: [...selected] })}
            className="button-secondary rounded-md px-3 py-1.5 text-xs font-medium disabled:opacity-50"
          >Remove {selected.size || ''} selected</button>
          <button
            type="button" disabled={list.member_count === 0 || remove.isPending}
            onClick={() => confirmToast({
              message: `Remove all ${list.member_count.toLocaleString()} leads from "${list.name}"? The leads stay in your lead base.`,
              confirmText: 'Clear list', onConfirm: () => remove.mutate({ all: true }),
            })}
            className="rounded-md border border-border px-3 py-1.5 text-xs font-medium text-destructive hover:bg-destructive/10 disabled:opacity-50"
          >Clear list</button>
        </div>
      </div>

      <div className="p-5 space-y-3">
        <div className="relative">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <input
            value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); setSelected(new Set()) }}
            placeholder="Search this list by name, email or company" className="input pl-9" aria-label="Search this list"
          />
        </div>

        {isLoading ? (
          <p className="py-8 text-center text-sm text-muted-foreground">Loading…</p>
        ) : items.length === 0 ? (
          <p className="py-8 text-center text-sm text-muted-foreground">
            {search ? 'No leads match your search.' : 'This list is empty. Use the panel above to add leads.'}
          </p>
        ) : (
          <div className="border border-border rounded-lg overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-muted text-xs text-muted-foreground">
                <tr>
                  <th className="w-10 px-3 py-2">
                    <input type="checkbox" checked={allSelected} aria-label="Select all on this page"
                      onChange={() => setSelected(allSelected ? new Set() : new Set(items.map((m) => m.lead_id)))} />
                  </th>
                  <th className="px-3 py-2 text-left font-medium">Name</th>
                  <th className="px-3 py-2 text-left font-medium">Email</th>
                  <th className="px-3 py-2 text-left font-medium">Company</th>
                </tr>
              </thead>
              <tbody>
                {items.map((m) => (
                  <tr key={m.lead_id} className="border-t border-border">
                    <td className="px-3 py-2"><input type="checkbox" checked={selected.has(m.lead_id)} onChange={() => toggle(m.lead_id)} aria-label={`Select ${m.name}`} /></td>
                    <td className="px-3 py-2 font-medium">{m.name}</td>
                    <td className="px-3 py-2">{m.email}</td>
                    <td className="px-3 py-2 text-muted-foreground">{m.company || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {data && data.total > data.per_page && (
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>{data.total.toLocaleString()} leads</span>
            <div className="flex items-center gap-2">
              <button disabled={page <= 1} onClick={() => setPage(page - 1)} className="button-secondary rounded-md px-3 py-1.5 disabled:opacity-50">Previous</button>
              <span>Page {page} of {totalPages}</span>
              <button disabled={page >= totalPages} onClick={() => setPage(page + 1)} className="button-secondary rounded-md px-3 py-1.5 disabled:opacity-50">Next</button>
            </div>
          </div>
        )}
      </div>
    </section>
  )
}
