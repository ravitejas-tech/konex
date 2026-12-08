import { useState, useRef, useEffect } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Search, ChevronDown, X, Check } from 'lucide-react'
import api from '../api/client'
import type { Lead } from '../types'

interface Props<T> {
  value: T | null
  onChange: (lead: T | null) => void
  search?: (query: string) => Promise<T[]>
}

/** Searchable single-select for leads. Queries the leads API server-side as the
 *  user types (debounced) so it scales past the client-side page limit. */
export default function LeadSearchSelect<T extends Omit<Lead, 'id'> & { id: string | number } = Lead>({ value, onChange, search }: Props<T>) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [debounced, setDebounced] = useState('')
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const t = setTimeout(() => setDebounced(query.trim()), 250)
    return () => clearTimeout(t)
  }, [query])

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', onClick)
    return () => document.removeEventListener('mousedown', onClick)
  }, [])

  const { data: leads = [], isLoading, error } = useQuery<T[]>({
    queryKey: ['lead-search', search ? 'native-proposal' : 'legacy', debounced],
    queryFn: () =>
      search ? search(debounced) : api
        .get<{ items: T[] }>(`/leads/?limit=25${debounced ? `&search=${encodeURIComponent(debounced)}` : ''}`)
        .then((r) => r.data.items),
    enabled: open,
  })

  return (
    <div className="relative" ref={ref}>
      {/* Trigger */}
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="input flex items-center justify-between w-full text-left"
      >
        <span className={value ? '' : 'text-muted-foreground'}>
          {value ? `${value.name} — ${value.email}` : 'Search and select a lead…'}
        </span>
        <div className="flex items-center gap-1 shrink-0">
          {value && (
            <span
              role="button"
              tabIndex={0}
              onClick={(e) => { e.stopPropagation(); onChange(null) }}
              className="p-0.5 text-muted-foreground hover:text-destructive"
            >
              <X size={14} />
            </span>
          )}
          <ChevronDown size={15} className="text-muted-foreground" />
        </div>
      </button>

      {open && (
        <div className="absolute z-50 mt-1 w-full bg-card border border-border rounded-lg shadow-2xl overflow-hidden">
          <div className="relative border-b border-border">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <input
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Type name or email…"
              className="w-full pl-9 pr-3 py-2.5 text-sm bg-transparent outline-none"
            />
          </div>
          <div className="max-h-64 overflow-y-auto">
            {isLoading ? (
              <div className="px-3 py-6 text-center text-sm text-muted-foreground">Searching…</div>
            ) : error ? (
              <div role="alert" className="px-3 py-6 text-center text-sm text-destructive">Could not load leads. Please try again.</div>
            ) : leads.length === 0 ? (
              <div className="px-3 py-6 text-center text-sm text-muted-foreground">No leads found</div>
            ) : (
              leads.map((l) => (
                <button
                  key={l.id}
                  type="button"
                  onClick={() => { onChange(l); setOpen(false); setQuery('') }}
                  className="w-full text-left px-3 py-2 hover:bg-muted/60 transition-colors flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="text-sm font-medium truncate">{l.name}</div>
                    <div className="text-xs text-muted-foreground truncate">{l.email}{l.company ? ` · ${l.company}` : ''}</div>
                  </div>
                  {value?.id === l.id && <Check size={15} className="text-primary shrink-0" />}
                </button>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  )
}
