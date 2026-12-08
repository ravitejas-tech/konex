import { useEffect, useState } from 'react'
import { Navigate } from 'react-router-dom'
import toast from 'react-hot-toast'
import { UserCog, Plus, Pencil, Trash2, X, Check } from 'lucide-react'
import { createUser, listRoles, listUsers, removeUser, updateUser, type PocketBaseRole, type PocketBaseUser } from '../api/roles'
import { useAuthStore } from '../store/auth'

interface UserFormState {
  username: string
  name: string
  email: string
  password: string
  role: string
}

interface EditFormState {
  name: string
  email: string
  role: string
  is_active: boolean
  password: string
}

const MODULE_LABELS: Record<string, string> = {
  dashboard:         'Dashboard',
  contact_requests:  'Contact Requests',
  leads:             'Leads',
  campaigns:         'Campaigns',
  email_blasts:      'Email Blasts',
  email_templates:   'Email Templates',
  proposals:         'Proposals',
  proposal_approval: 'Proposal Approval',
  pipeline:          'Pipeline',
  senders:           'Senders',
  domains:           'Domain Reputation',
  calendar:          'Calendar',
  users:             'User Management',
}

export default function UsersPage() {
  const currentUser = useAuthStore((s) => s.user)

  // Guard — non-admin users who somehow land here get redirected
  if (!currentUser?.modules?.includes('users')) {
    return <Navigate to="/dashboard" replace />
  }

  const [users, setUsers] = useState<PocketBaseUser[]>([])
  const [loading, setLoading] = useState(true)
  const [showCreate, setShowCreate] = useState(false)
  const [editingId, setEditingId] = useState<string | number | null>(null)
  const [deletingId, setDeletingId] = useState<string | number | null>(null)
  const [availableRoles, setAvailableRoles] = useState<PocketBaseRole[]>([])

  const emptyForm: UserFormState = { username: '', name: '', email: '', password: '', role: '' }
  const [form, setForm] = useState<UserFormState>(emptyForm)
  const [editForm, setEditForm] = useState<EditFormState>({ name: '', email: '', role: '', is_active: true, password: '' })
  const [saving, setSaving] = useState(false)

  const fetchUsers = async () => {
    try {
      setUsers(await listUsers())
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to load users')
    } finally {
      setLoading(false)
    }
  }

  const fetchRoles = async () => {
    try {
      setAvailableRoles(await listRoles())
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to load roles')
    }
  }

  useEffect(() => { fetchUsers(); fetchRoles() }, [])

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault()
    setSaving(true)
    try {
      const role = availableRoles.find((item) => item.id === form.role)
      if (!role) throw new Error(`Role "${form.role}" does not exist`)
      await createUser({
        ...form,
        is_active: true,
        created: new Date().toISOString(),
      })
      toast.success('User created')
      setShowCreate(false)
      setForm(emptyForm)
      await fetchUsers()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to create user')
    } finally {
      setSaving(false)
    }
  }

  const startEdit = (user: PocketBaseUser) => {
    setEditingId(user.id)
    setEditForm({ name: user.name, email: user.email, role: user.role, is_active: user.is_active, password: '' })
  }

  const handleUpdate = async (userId: string) => {
    setSaving(true)
    try {
      const role = availableRoles.find((item) => item.id === editForm.role)
      if (!role) throw new Error(`Role "${editForm.role}" does not exist`)
      const payload: Parameters<typeof updateUser>[1] = {
        name: editForm.name,
        email: editForm.email,
        role: editForm.role,
        is_active: editForm.is_active,
      }
      if (editForm.password) payload.password = editForm.password
      await updateUser(userId, payload)
      toast.success('User updated')
      setEditingId(null)
      await fetchUsers()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to update user')
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async (userId: string) => {
    if (currentUser?.id === userId) {
      toast.error('Cannot delete your own account')
      return
    }
    try {
      await removeUser(userId)
      toast.success('User deleted')
      setDeletingId(null)
      await fetchUsers()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to delete user')
    }
  }

  return (
    <div>
      {/* Header */}
      <div className="flex items-center justify-between mb-6">
        <div className="flex items-center gap-3">
          <UserCog size={22} className="text-primary" />
          <div>
            <h1 className="text-xl font-semibold">User Management</h1>
            <p className="text-sm text-muted-foreground">Manage team members and their access</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => { setShowCreate(true); setEditingId(null) }}
            className="flex items-center gap-2 button-primary rounded-lg px-4 py-2 text-sm font-medium transition-colors"
          >
            <Plus size={15} />
            Add user
          </button>
        </div>
      </div>

      {/* Create form */}
      {showCreate && (
        <div className="mb-6 surface p-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-medium text-sm">New user</h2>
            <button onClick={() => setShowCreate(false)} className="text-muted-foreground hover:text-foreground">
              <X size={16} />
            </button>
          </div>
          <form onSubmit={handleCreate} className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-muted-foreground mb-1">Username</label>
              <input
                required
                value={form.username}
                onChange={(e) => setForm({ ...form, username: e.target.value })}
                className="w-full border border-input bg-background rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary"
                placeholder="john_doe"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-muted-foreground mb-1">Full name</label>
              <input
                required
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                className="w-full border border-input bg-background rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary"
                placeholder="John Doe"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-muted-foreground mb-1">Email</label>
              <input
                required
                type="email"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                className="w-full border border-input bg-background rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary"
                placeholder="john@example.com"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-muted-foreground mb-1">Password</label>
              <input
                required
                type="password"
                value={form.password}
                onChange={(e) => setForm({ ...form, password: e.target.value })}
                className="w-full border border-input bg-background rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary"
                placeholder="••••••••"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-muted-foreground mb-1">Role</label>
              <select
                required
                value={form.role}
                onChange={(e) => setForm({ ...form, role: e.target.value })}
                className="w-full border border-input bg-background rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary"
              >
                <option value="" disabled>Select a role</option>
                {availableRoles.map((r) => (
                  <option key={r.id} value={r.id}>{r.label}</option>
                ))}
              </select>
            </div>
            <div className="flex items-end">
              <div className="w-full bg-muted rounded-lg px-3 py-2 text-xs text-muted-foreground">
                <span className="font-medium text-foreground">Modules:</span>{' '}
                {availableRoles.find((r) => r.id === form.role)?.modules.map((m) => MODULE_LABELS[m] ?? m).join(', ')}
              </div>
            </div>
            <div className="col-span-2 flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShowCreate(false)}
                className="px-4 py-2 text-sm rounded-lg border border-input hover:bg-muted transition-colors"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-2 text-sm rounded-lg button-primary transition-colors disabled:opacity-60"
              >
                {saving ? 'Creating…' : 'Create user'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Table */}
      <div className="surface overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-sm text-muted-foreground">Loading…</div>
        ) : users.length === 0 ? (
          <div className="p-8 text-center text-sm text-muted-foreground">No users found</div>
        ) : (
          <table className="w-full text-sm">
            <thead className="bg-muted border-b border-border">
              <tr>
                <th className="text-left px-4 py-3 text-xs font-medium text-muted-foreground">Name</th>
                <th className="text-left px-4 py-3 text-xs font-medium text-muted-foreground">Username</th>
                <th className="text-left px-4 py-3 text-xs font-medium text-muted-foreground">Role</th>
                <th className="text-left px-4 py-3 text-xs font-medium text-muted-foreground">Modules</th>
                <th className="text-left px-4 py-3 text-xs font-medium text-muted-foreground">Status</th>
                <th className="text-right px-4 py-3 text-xs font-medium text-muted-foreground">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {users.map((user) =>
                editingId === user.id ? (
                  <tr key={user.id} className="bg-muted">
                    <td className="px-4 py-2" colSpan={6}>
                      <div className="grid grid-cols-5 gap-2 items-end">
                        <div>
                          <label className="block text-xs text-muted-foreground mb-1">Full name</label>
                          <input
                            value={editForm.name}
                            onChange={(e) => setEditForm({ ...editForm, name: e.target.value })}
                            className="w-full border border-input bg-background rounded-md px-2 py-1.5 text-xs focus:outline-none focus:ring-1 focus:ring-primary"
                          />
                        </div>
                        <div>
                          <label className="block text-xs text-muted-foreground mb-1">Email</label>
                          <input
                            type="email"
                            value={editForm.email}
                            onChange={(e) => setEditForm({ ...editForm, email: e.target.value })}
                            className="w-full border border-input bg-background rounded-md px-2 py-1.5 text-xs focus:outline-none focus:ring-1 focus:ring-primary"
                          />
                        </div>
                        <div>
                          <label className="block text-xs text-muted-foreground mb-1">Role</label>
                          <select
                            value={editForm.role}
                            onChange={(e) => setEditForm({ ...editForm, role: e.target.value })}
                            className="w-full border border-input bg-background rounded-md px-2 py-1.5 text-xs focus:outline-none focus:ring-1 focus:ring-primary"
                          >
                            {availableRoles.map((r) => (
                              <option key={r.id} value={r.id}>{r.label}</option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label className="block text-xs text-muted-foreground mb-1">New password</label>
                          <input
                            type="password"
                            value={editForm.password}
                            onChange={(e) => setEditForm({ ...editForm, password: e.target.value })}
                            placeholder="leave blank to keep"
                            className="w-full border border-input bg-background rounded-md px-2 py-1.5 text-xs focus:outline-none focus:ring-1 focus:ring-primary"
                          />
                        </div>
                        <div className="flex items-center gap-2 justify-end">
                          <label className="flex items-center gap-1 text-xs text-muted-foreground cursor-pointer">
                            <input
                              type="checkbox"
                              checked={editForm.is_active}
                              onChange={(e) => setEditForm({ ...editForm, is_active: e.target.checked })}
                              className="rounded"
                            />
                            Active
                          </label>
                          <button
                            onClick={() => handleUpdate(user.id)}
                            disabled={saving}
                            className="p-1.5 rounded-md button-primary disabled:opacity-60"
                          >
                            <Check size={13} />
                          </button>
                          <button
                            onClick={() => setEditingId(null)}
                            className="p-1.5 rounded-md border border-input hover:bg-muted"
                          >
                            <X size={13} />
                          </button>
                        </div>
                      </div>
                    </td>
                  </tr>
                ) : (
                  <tr 
                    key={user.id} 
                    onClick={() => startEdit(user)}
                    className="hover:bg-muted transition-colors cursor-pointer"
                  >
                    <td className="px-4 py-3">
                      <div className="font-medium">{user.name}</div>
                      <div className="text-xs text-muted-foreground">{user.email}</div>
                    </td>
                    <td className="px-4 py-3 text-muted-foreground font-mono text-xs">{user.username}</td>
                    <td className="px-4 py-3">
                      <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium ${
                        availableRoles.find((r) => r.id === user.role)?.name === 'admin'
                            ? 'chip-primary'
                            : 'chip-accent'
                      }`}>
                        {availableRoles.find((r) => r.id === user.role)?.label ?? user.role}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap gap-1">
                        {(availableRoles.find((r) => r.id === user.role)?.modules ?? []).map((m) => (
                          <span key={m} className="inline-flex items-center px-1.5 py-0.5 rounded text-xs bg-muted text-muted-foreground">
                            {MODULE_LABELS[m] ?? m}
                          </span>
                        ))}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium ${
                        user.is_active ? 'chip-primary' : 'chip-muted'
                      }`}>
                        {user.is_active ? 'Active' : 'Inactive'}
                      </span>
                    </td>
                    <td className="px-4 py-3" onClick={(e) => e.stopPropagation()}>
                      <div className="flex items-center justify-end gap-2">
                        <button
                          onClick={() => startEdit(user)}
                          className="p-1.5 rounded-md text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
                          title="Edit"
                        >
                          <Pencil size={13} />
                        </button>
                        {currentUser?.id !== user.id && (
                          deletingId === user.id ? (
                            <div className="flex items-center gap-1">
                              <span className="text-xs text-muted-foreground">Sure?</span>
                              <button
                                onClick={() => handleDelete(user.id)}
                              className="p-1.5 rounded-md text-destructive icon-btn-destructive transition-colors"
                              >
                                <Check size={13} />
                              </button>
                              <button
                                onClick={() => setDeletingId(null)}
                                className="p-1.5 rounded-md hover:bg-muted transition-colors"
                              >
                                <X size={13} />
                              </button>
                            </div>
                          ) : (
                            <button
                              onClick={() => setDeletingId(user.id)}
                              className="p-1.5 rounded-md text-muted-foreground hover:text-destructive icon-btn-destructive transition-colors"
                              title="Delete"
                            >
                              <Trash2 size={13} />
                            </button>
                          )
                        )}
                      </div>
                    </td>
                  </tr>
                )
              )}
            </tbody>
          </table>
        )}
      </div>
    </div>
  )
}
