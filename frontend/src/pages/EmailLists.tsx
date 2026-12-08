import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, ListChecks, Pencil, Plus, Trash2, X } from 'lucide-react'
import toast from 'react-hot-toast'
import { createEmailList, deleteEmailList, listEmailLists, updateEmailList, type EmailList } from '../api/emailLists'
import EmailListAddLeads from '../components/EmailListAddLeads'
import EmailListMembers from '../components/EmailListMembers'
import { apiMessage } from '../lib/apiMessage'
import { confirmToast } from '../lib/confirmToast'

export default function EmailLists() {
  const qc = useQueryClient()
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [editing, setEditing] = useState<EmailList | 'new' | null>(null)

  const { data: lists = [], isLoading, isError } = useQuery({ queryKey: ['email-lists'], queryFn: listEmailLists })
  const selected = lists.find((l) => l.id === selectedId) ?? null
  const refresh = () => qc.invalidateQueries({ queryKey: ['email-lists'] })

  // Select the first list once they load, and move off a list that was deleted.
  useEffect(() => {
    if (!isLoading && !selected && lists.length > 0) setSelectedId(lists[0].id)
  }, [isLoading, selected, lists])

  const remove = useMutation({
    mutationFn: (id: string) => deleteEmailList(id),
    onSuccess: () => { setSelectedId(null); refresh(); toast.success('List deleted') },
    onError: (error) => toast.error(apiMessage(error, 'Could not delete the list')),
  })

  return (
    <div>
      <Link to="/email-blasts" className="inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground mb-3">
        <ArrowLeft size={13} /> Email blasts
      </Link>
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold">Lists</h1>
          <p className="text-sm text-muted-foreground mt-0.5">
            A list is a set of leads you can pick as the recipients when you set up an email blast.
          </p>
        </div>
        <button onClick={() => setEditing('new')} className="button-primary flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium">
          <Plus size={15} /> New list
        </button>
      </div>

      {isLoading ? (
        <div className="py-20 text-center text-sm text-muted-foreground">Loading…</div>
      ) : isError ? (
        <div role="alert" className="surface py-16 text-center text-sm text-destructive">Unable to load lists.</div>
      ) : lists.length === 0 ? (
        <div className="surface py-20 text-center">
          <ListChecks size={32} className="mx-auto text-muted-foreground mb-3" />
          <p className="text-sm font-medium">No lists yet</p>
          <p className="text-xs text-muted-foreground mt-1">Create one, then add leads from your lead base or a CSV.</p>
        </div>
      ) : (
        <div className="grid gap-6 md:grid-cols-[260px_minmax(0,1fr)]">
          <ul className="surface p-2 space-y-1 self-start" aria-label="Lists">
            {lists.map((list) => (
              <li key={list.id}>
                <button
                  onClick={() => setSelectedId(list.id)}
                  aria-current={list.id === selectedId}
                  className={`w-full text-left rounded-md px-3 py-2 transition-colors ${
                    list.id === selectedId ? 'bg-muted' : 'hover:bg-muted/50'
                  }`}
                >
                  <div className="text-sm font-medium truncate">{list.name}</div>
                  <div className="text-xs text-muted-foreground">{list.member_count} lead{list.member_count === 1 ? '' : 's'}</div>
                </button>
              </li>
            ))}
          </ul>

          {selected && (
            <ListDetail
              key={selected.id}
              list={selected}
              otherLists={lists.filter((l) => l.id !== selected.id)}
              onEdit={() => setEditing(selected)}
              onDelete={() => confirmToast({
                message: `Delete "${selected.name}"? The leads stay; blasts already set up keep their recipients.`,
                onConfirm: () => remove.mutate(selected.id),
              })}
              onChanged={refresh}
            />
          )}
        </div>
      )}

      {editing && (
        <ListModal
          list={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={(saved) => { setEditing(null); setSelectedId(saved.id); refresh() }}
        />
      )}
    </div>
  )
}

function ListDetail({ list, otherLists, onEdit, onDelete, onChanged }: {
  list: EmailList
  otherLists: EmailList[]
  onEdit: () => void
  onDelete: () => void
  onChanged: () => void
}) {
  const qc = useQueryClient()
  // Anything that changes membership refreshes the counts, the member table and the lead browser.
  const changed = () => {
    qc.invalidateQueries({ queryKey: ['email-list-members', list.id] })
    qc.invalidateQueries({ queryKey: ['email-list-browse', list.id] })
    onChanged()
  }

  return (
    <div className="space-y-6 min-w-0">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <h2 className="text-lg font-semibold truncate">{list.name}</h2>
          {list.description && <p className="text-sm text-muted-foreground mt-0.5">{list.description}</p>}
          <p className="text-xs text-muted-foreground mt-1">
            {list.member_count.toLocaleString()} lead{list.member_count === 1 ? '' : 's'} · created by {list.created_by || 'unknown'}
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button onClick={onEdit} aria-label="Rename list" className="p-2 rounded-md border border-border text-muted-foreground hover:text-foreground"><Pencil size={14} /></button>
          <button onClick={onDelete} aria-label="Delete list" className="p-2 rounded-md border border-border text-muted-foreground hover:text-destructive"><Trash2 size={14} /></button>
        </div>
      </div>

      <EmailListAddLeads list={list} otherLists={otherLists} onChanged={changed} />
      <EmailListMembers list={list} onChanged={changed} />
    </div>
  )
}

function ListModal({ list, onClose, onSaved }: { list: EmailList | null; onClose: () => void; onSaved: (saved: EmailList) => void }) {
  const [name, setName] = useState(list?.name ?? '')
  const [description, setDescription] = useState(list?.description ?? '')
  const save = useMutation({
    mutationFn: () => {
      const input = { name: name.trim(), description: description.trim() }
      return list ? updateEmailList(list.id, input) : createEmailList(input)
    },
    onSuccess: (saved) => { toast.success(list ? 'List updated' : 'List created'); onSaved(saved) },
    onError: (error) => toast.error(apiMessage(error, 'Could not save the list')),
  })

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm">
      <form
        onSubmit={(e) => { e.preventDefault(); if (!name.trim()) { toast.error('A list needs a name'); return } save.mutate() }}
        className="w-full max-w-md bg-card border border-border rounded-xl shadow-xl mx-4"
      >
        <div className="flex items-center justify-between px-6 py-4 border-b border-border">
          <h2 className="text-base font-semibold">{list ? 'Edit list' : 'New list'}</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="text-muted-foreground hover:text-foreground"><X size={16} /></button>
        </div>
        <div className="px-6 py-5 space-y-4">
          <div>
            <label className="block text-xs font-medium text-muted-foreground mb-1">Name *</label>
            <input autoFocus value={name} onChange={(e) => setName(e.target.value)} maxLength={120} placeholder="e.g. Furniture brands, US" className="input" />
          </div>
          <div>
            <label className="block text-xs font-medium text-muted-foreground mb-1">Description</label>
            <textarea value={description} onChange={(e) => setDescription(e.target.value)} maxLength={500} rows={3} className="input resize-y" />
          </div>
        </div>
        <div className="flex justify-end gap-2 px-6 py-4 border-t border-border">
          <button type="button" onClick={onClose} className="px-4 py-2 text-sm font-medium rounded-md border border-border text-muted-foreground hover:bg-muted">Cancel</button>
          <button type="submit" disabled={save.isPending} className="button-primary px-4 py-2 text-sm font-medium rounded-md disabled:opacity-50">
            {save.isPending ? 'Saving…' : 'Save'}
          </button>
        </div>
      </form>
    </div>
  )
}
