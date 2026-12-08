import { useCallback, useEffect, useMemo, useState } from 'react'
import { Plus, Trash2, Loader2, KeyRound, Lock, Users as UsersIcon, Search } from 'lucide-react'
import toast from 'react-hot-toast'
import clsx from 'clsx'
import {
  AVAILABLE_MODULES, createRole, listRoles, listUsers, removeRole, updateRole, type PocketBaseRole,
} from '../api/roles'

// Same sections as the sidebar so the permission editor mirrors what users will see.
const MODULE_GROUPS: { label: string; description: string; keys: string[] }[] = [
  { label: 'General', description: 'Landing page for everyone', keys: ['dashboard'] },
  {
    label: 'Sales CRM',
    description: 'Inbound requests, leads, deals and proposals',
    keys: ['contact_requests', 'leads', 'pipeline', 'deals', 'proposals', 'proposal_approval'],
  },
  {
    label: 'Marketing Studio',
    description: 'Campaigns and outbound email',
    keys: ['campaigns', 'calendar', 'email_blasts', 'email_templates'],
  },
  {
    label: 'Settings',
    description: 'Email delivery and administration',
    keys: ['senders', 'domains', 'users'],
  },
]

const sameSet = (a: string[], b: string[]) => a.length === b.length && a.every((x) => b.includes(x))

function Toggle({ checked, onChange, disabled }: { checked: boolean; onChange: () => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={onChange}
      className={clsx(
        'relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors disabled:opacity-40 disabled:cursor-not-allowed',
        checked ? 'bg-primary' : 'bg-muted-foreground/30',
      )}
    >
      <span className={clsx('inline-block h-4 w-4 rounded-full bg-white shadow transition-transform', checked ? 'translate-x-4' : 'translate-x-0.5')} />
    </button>
  )
}

export default function Roles() {
  const [roles, setRoles] = useState<PocketBaseRole[]>([])
  const [userCounts, setUserCounts] = useState<Record<string, number>>({})
  const [loading, setLoading] = useState(true)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [draft, setDraft] = useState<{ label: string; modules: string[] } | null>(null)
  const [search, setSearch] = useState('')
  const [saving, setSaving] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [creating, setCreating] = useState(false)
  const [newForm, setNewForm] = useState({ name: '', label: '' })

  const moduleLabel = useMemo(() => Object.fromEntries(AVAILABLE_MODULES.map((m) => [m.key, m.label])), [])
  const selected = roles.find((r) => r.id === selectedId) ?? null

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const [rs, users] = await Promise.all([listRoles(), listUsers().catch(() => [])])
      setRoles(rs)
      setUserCounts(users.reduce<Record<string, number>>((acc, u) => ({ ...acc, [u.role]: (acc[u.role] ?? 0) + 1 }), {}))
      setSelectedId((cur) => cur && rs.some((r) => r.id === cur) ? cur : rs[0]?.id ?? null)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to load roles')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { load() }, [load])

  // Reset the editable draft whenever a different role is selected.
  useEffect(() => {
    setDraft(selected ? { label: selected.label, modules: [...selected.modules] } : null)
    setConfirmDelete(false)
  }, [selected?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  const dirty = !!selected && !!draft && (draft.label !== selected.label || !sameSet(draft.modules, selected.modules))

  const toggle = (keys: string[], on: boolean) =>
    setDraft((d) => d && {
      ...d,
      modules: on ? Array.from(new Set([...d.modules, ...keys])) : d.modules.filter((m) => !keys.includes(m)),
    })

  const handleSave = async () => {
    if (!selected || !draft) return
    setSaving(true)
    try {
      const updated = await updateRole(selected.id, { label: draft.label.trim(), modules: draft.modules })
      setRoles((prev) => prev.map((r) => (r.id === updated.id ? updated : r)))
      toast.success('Role saved. Changes apply on next login.')
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to save role')
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async () => {
    if (!selected) return
    try {
      await removeRole(selected.id)
      toast.success(`Role "${selected.label}" deleted`)
      setSelectedId(null)
      await load()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to delete role')
      setConfirmDelete(false)
    }
  }

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault()
    setSaving(true)
    try {
      const role = await createRole({ name: newForm.name, label: newForm.label.trim(), modules: ['dashboard'], is_system: false })
      setRoles((prev) => [...prev, role])
      setSelectedId(role.id)
      setCreating(false)
      setNewForm({ name: '', label: '' })
      toast.success(`Role "${role.label}" created. Choose its modules and save.`)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to create role')
    } finally {
      setSaving(false)
    }
  }

  const visibleRoles = roles.filter((r) => `${r.label} ${r.name}`.toLowerCase().includes(search.toLowerCase()))
  const knownKeys = new Set(MODULE_GROUPS.flatMap((g) => g.keys))
  const otherKeys = AVAILABLE_MODULES.map((m) => m.key).filter((k) => !knownKeys.has(k))
  const groups = otherKeys.length
    ? [...MODULE_GROUPS, { label: 'Other', description: '', keys: otherKeys }]
    : MODULE_GROUPS
  const isAdminRole = selected?.name === 'admin'

  return (
    <div className="max-w-6xl">
      <div className="flex items-center gap-3 mb-6">
        <KeyRound size={22} className="text-primary" />
        <div>
          <h1 className="text-xl font-semibold">Roles &amp; Permissions</h1>
          <p className="text-sm text-muted-foreground">Choose which parts of Scoutr each role can open.</p>
        </div>
      </div>

      {loading ? (
        <div className="flex items-center justify-center py-24 text-muted-foreground gap-2">
          <Loader2 size={18} className="animate-spin" />
          <span className="text-sm">Loading…</span>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-[18rem_1fr] gap-5 items-start">
          {/* Role list */}
          <div className="bg-card border border-border rounded-2xl p-3">
            <div className="relative mb-2">
              <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search roles"
                className="w-full border border-input bg-background rounded-lg pl-8 pr-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-primary"
              />
            </div>
            <div className="space-y-1">
              {visibleRoles.map((r) => (
                <button
                  key={r.id}
                  onClick={() => { setSelectedId(r.id); setCreating(false) }}
                  className={clsx(
                    'w-full text-left px-3 py-2 rounded-lg border transition-colors',
                    r.id === selectedId && !creating ? 'nav-item-active' : 'border-transparent hover:bg-muted',
                  )}
                >
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-medium truncate">{r.label}</span>
                    {r.is_system && <Lock size={11} className="text-muted-foreground shrink-0" />}
                  </div>
                  <div className="flex items-center gap-3 mt-0.5 text-xs text-muted-foreground">
                    <span>{r.modules.length} modules</span>
                    <span className="flex items-center gap-1"><UsersIcon size={11} />{userCounts[r.id] ?? 0}</span>
                  </div>
                </button>
              ))}
              {visibleRoles.length === 0 && <p className="text-xs text-muted-foreground px-3 py-2">No roles match.</p>}
            </div>
            <button
              onClick={() => setCreating(true)}
              className="mt-3 w-full flex items-center justify-center gap-2 text-sm text-muted-foreground hover:text-foreground border border-dashed border-border hover:border-primary rounded-lg px-3 py-2 transition-colors"
            >
              <Plus size={14} />
              New role
            </button>
          </div>

          {/* Detail */}
          <div className="bg-card border border-border rounded-2xl">
            {creating ? (
              <form onSubmit={handleCreate} className="p-6 space-y-4">
                <h2 className="text-base font-semibold">New role</h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs text-muted-foreground mb-1">Display label</label>
                    <input
                      required
                      autoFocus
                      value={newForm.label}
                      onChange={(e) => setNewForm({
                        label: e.target.value,
                        name: e.target.value.toLowerCase().trim().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, ''),
                      })}
                      placeholder="e.g. Sales Manager"
                      className="w-full border border-input bg-background rounded-lg px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-primary"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-muted-foreground mb-1">Identifier (cannot be changed later)</label>
                    <input
                      required
                      value={newForm.name}
                      onChange={(e) => setNewForm({ ...newForm, name: e.target.value.toLowerCase().replace(/\s+/g, '_') })}
                      className="w-full border border-input bg-background rounded-lg px-3 py-1.5 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-primary"
                    />
                  </div>
                </div>
                <div className="flex justify-end gap-2">
                  <button type="button" onClick={() => setCreating(false)} className="px-3 py-1.5 text-sm rounded-lg border border-input hover:bg-muted transition-colors">
                    Cancel
                  </button>
                  <button type="submit" disabled={saving} className="px-3 py-1.5 text-sm rounded-lg button-primary disabled:opacity-60">
                    {saving ? 'Creating…' : 'Create role'}
                  </button>
                </div>
              </form>
            ) : selected && draft ? (
              <>
                <div className="flex flex-wrap items-start justify-between gap-3 p-6 border-b border-border">
                  <div className="min-w-0 flex-1">
                    <input
                      value={draft.label}
                      onChange={(e) => setDraft({ ...draft, label: e.target.value })}
                      aria-label="Role label"
                      className="text-lg font-semibold bg-transparent border-b border-transparent hover:border-input focus:border-primary focus:outline-none w-full max-w-sm"
                    />
                    <div className="flex items-center gap-2 mt-1 text-xs text-muted-foreground">
                      <span className="font-mono">{selected.name}</span>
                      {selected.is_system && <span className="px-1.5 py-0.5 rounded bg-muted font-medium uppercase tracking-wide text-[10px]">system</span>}
                      <span>· {userCounts[selected.id] ?? 0} users</span>
                    </div>
                  </div>
                  {!selected.is_system && (
                    confirmDelete ? (
                      <div className="flex items-center gap-2 text-sm">
                        <span className="text-muted-foreground">Delete this role?</span>
                        <button onClick={handleDelete} className="px-2.5 py-1 rounded-lg bg-destructive text-white text-xs font-medium">Delete</button>
                        <button onClick={() => setConfirmDelete(false)} className="px-2.5 py-1 rounded-lg border border-input text-xs hover:bg-muted">Cancel</button>
                      </div>
                    ) : (
                      <button
                        onClick={() => setConfirmDelete(true)}
                        className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-destructive transition-colors"
                      >
                        <Trash2 size={13} />
                        Delete role
                      </button>
                    )
                  )}
                </div>

                {isAdminRole && (
                  <div className="mx-6 mt-5 info-banner text-sm">
                    Admins keep some privileges that are not module-based, such as managing roles.
                    Removing modules here only hides those sections from the admin role.
                  </div>
                )}

                <div className="p-6 space-y-6">
                  {groups.map((g) => {
                    const on = g.keys.filter((k) => draft.modules.includes(k)).length
                    const all = on === g.keys.length
                    return (
                      <section key={g.label}>
                        <div className="flex items-center justify-between mb-2">
                          <div>
                            <h3 className="text-sm font-semibold">{g.label}</h3>
                            {g.description && <p className="text-xs text-muted-foreground">{g.description}</p>}
                          </div>
                          <button
                            onClick={() => toggle(g.keys, !all)}
                            className="text-xs text-primary hover:underline"
                          >
                            {all ? 'Clear all' : 'Select all'} ({on}/{g.keys.length})
                          </button>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          {g.keys.map((k) => {
                            const checked = draft.modules.includes(k)
                            return (
                              <div key={k} className={clsx('flex items-center justify-between rounded-lg border px-3 py-2', checked ? 'border-primary/40 bg-primary/5' : 'border-border')}>
                                <span className="text-sm">{moduleLabel[k] ?? k}</span>
                                <Toggle checked={checked} onChange={() => toggle([k], !checked)} />
                              </div>
                            )
                          })}
                        </div>
                      </section>
                    )
                  })}
                </div>

                <div className="flex items-center justify-between gap-3 px-6 py-4 border-t border-border">
                  <span className="text-xs text-muted-foreground">
                    {dirty ? 'You have unsaved changes.' : 'Changes take effect when users next sign in.'}
                  </span>
                  <div className="flex gap-2">
                    <button
                      disabled={!dirty || saving}
                      onClick={() => setDraft({ label: selected.label, modules: [...selected.modules] })}
                      className="px-3 py-1.5 text-sm rounded-lg border border-input hover:bg-muted disabled:opacity-40 transition-colors"
                    >
                      Discard
                    </button>
                    <button
                      disabled={!dirty || saving || !draft.label.trim()}
                      onClick={handleSave}
                      className="px-4 py-1.5 text-sm rounded-lg button-primary disabled:opacity-40"
                    >
                      {saving ? 'Saving…' : 'Save changes'}
                    </button>
                  </div>
                </div>
              </>
            ) : (
              <div className="p-12 text-center text-sm text-muted-foreground">Select a role, or create a new one.</div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
