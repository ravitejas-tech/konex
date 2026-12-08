import { useEffect, useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useNavigate, useSearchParams } from 'react-router-dom'
import toast from 'react-hot-toast'
import { RefreshCw, Trash2, CheckCircle, Loader2, ShieldCheck, Pencil, X, Save, Mail } from 'lucide-react'
import { deleteSender, listSenders, startGmailConnection, testSenderConnection, updateSender, type PocketBaseSenderAccount } from '../api/senders'
import { confirmToast } from '../lib/confirmToast'

interface ConnectForm {
  name: string
  is_default: boolean
}

const emptyConnectForm = (): ConnectForm => ({ name: '', is_default: false })

export default function Senders() {
  const qc = useQueryClient()
  const [searchParams] = useSearchParams()
  const navigate = useNavigate()

  const [showForm, setShowForm] = useState(false)
  const [connectForm, setConnectForm] = useState<ConnectForm>(emptyConnectForm())
  const [isConnecting, setIsConnecting] = useState(false)
  const [testingId, setTestingId] = useState<string | null>(null)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editForm, setEditForm] = useState<Partial<ConnectForm>>({})

  // Handle OAuth redirect result (?connected=true or ?error=...)
  useEffect(() => {
    const connected = searchParams.get('connected')
    const error = searchParams.get('error')
    if (connected === 'true') {
      toast.success('Gmail account connected successfully')
      qc.invalidateQueries({ queryKey: ['senders'] })
      navigate('/senders', { replace: true })
    } else if (error) {
      const messages: Record<string, string> = {
        invalid_state: 'OAuth session expired — please try again',
        auth_failed: 'Authentication failed — please log in again',
        token_exchange_failed: 'Google could not exchange the auth code',
        no_refresh_token: 'No refresh token returned — please try connecting again',
        profile_failed: 'Could not retrieve Gmail profile',
      }
      toast.error(messages[error] ?? `Connection failed: ${error}`)
      navigate('/senders', { replace: true })
    }
  }, [searchParams, qc, navigate])

  const { data: senders = [], isLoading, isError } = useQuery<PocketBaseSenderAccount[]>({
    queryKey: ['senders'],
    queryFn: listSenders,
  })

  const updateMutation = useMutation({
    mutationFn: ({ id, data }: { id: string; data: Partial<ConnectForm> }) =>
      updateSender(id, data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['senders'] })
      qc.invalidateQueries({ queryKey: ['campaigns'] })
      toast.success('Sender updated')
      setEditingId(null)
      setEditForm({})
    },
    onError: (error) => toast.error(error instanceof Error ? error.message : 'Failed to update sender'),
  })

  const deleteMutation = useMutation({
    mutationFn: deleteSender,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['senders'] })
      toast.success('Sender account removed')
    },
    onError: (error) => toast.error(error instanceof Error ? error.message : 'Failed to delete sender'),
  })

  const startOAuth = async (name: string, is_default: boolean, sender_id?: string) => {
    setIsConnecting(true)
    try {
      const url = await startGmailConnection(name, is_default, sender_id)
      window.location.href = url
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not start Gmail connection')
      setIsConnecting(false)
    }
  }

  const handleConnect = () => {
    if (!connectForm.name.trim()) return toast.error('Display name is required')
    startOAuth(connectForm.name.trim(), connectForm.is_default)
  }

  const handleReconnect = (s: PocketBaseSenderAccount) => startOAuth(s.name, s.is_default, s.id)

  const handleTest = async (id: string) => {
    setTestingId(id)
    try {
      await testSenderConnection(id)
      toast.success('Token valid — Gmail connection is working')
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Token exchange failed')
    } finally {
      setTestingId(null)
    }
  }

  const handleDelete = (id: string) => {
    confirmToast({
      message: 'Delete this sender account? Campaigns using it will retain their sender name/email but lose the credential link.',
      onConfirm: () => deleteMutation.mutate(id),
    })
  }

  return (
    <div>
      <div className="mb-6 flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold">Sender Accounts</h1>
          <p className="text-sm text-muted-foreground mt-0.5">Gmail accounts used to send campaigns</p>
        </div>
        <button
          onClick={() => setShowForm(!showForm)}
          className="flex items-center gap-1.5 button-primary rounded-lg px-4 py-2 text-sm font-medium transition-colors"
        >
          <Mail size={14} />
          Add sender
        </button>
      </div>

      {/* Connect form */}
      {showForm && (
        <div className="surface p-6 mb-6 space-y-4 max-w-xl">
          <h2 className="font-semibold text-sm">Connect a Gmail account</h2>
          <p className="text-xs text-muted-foreground">
            Enter a display name, then click <strong>Connect Gmail</strong>. You'll be redirected to
            Google to sign in with the account you want to send from — no API keys needed.
          </p>

          <div className="space-y-3">
            <div>
              <label className="block text-xs font-medium mb-1">Display name</label>
              <input
                type="text"
                placeholder="Sakshi Ramgir"
                value={connectForm.name}
                onChange={(e) => setConnectForm({ ...connectForm, name: e.target.value })}
                className="input w-full"
              />
            </div>
            <label className="flex items-center gap-2 text-sm cursor-pointer select-none">
              <input
                type="checkbox"
                checked={connectForm.is_default}
                onChange={(e) => setConnectForm({ ...connectForm, is_default: e.target.checked })}
                className="rounded border-input text-primary"
              />
              Set as default sender
            </label>
          </div>

          <div className="flex gap-3 pt-1">
            <button
              onClick={handleConnect}
              disabled={isConnecting}
              className="button-primary flex items-center gap-2 rounded-lg px-5 py-2 text-sm font-medium transition-colors disabled:opacity-60"
            >
              {isConnecting ? <Loader2 size={14} className="animate-spin" /> : <Mail size={14} />}
              {isConnecting ? 'Redirecting to Google…' : 'Connect Gmail'}
            </button>
            <button
              onClick={() => { setShowForm(false); setConnectForm(emptyConnectForm()) }}
              className="border border-border text-foreground rounded-lg px-5 py-2 text-sm font-medium hover:bg-muted transition-colors"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* Senders list */}
      {isLoading ? (
        <div className="text-sm text-muted-foreground py-8 text-center">Loading…</div>
      ) : isError ? (
        <div role="alert" className="surface py-12 text-center text-sm text-destructive">
          Unable to load sender accounts from PocketBase.
        </div>
      ) : senders.length === 0 ? (
        <div className="surface p-10 text-center">
          <ShieldCheck size={32} className="mx-auto text-muted-foreground mb-3" />
          <p className="text-sm font-medium text-muted-foreground">No sender accounts yet</p>
          <p className="text-xs text-muted-foreground mt-1">Click "Add sender" to connect a Gmail account</p>
        </div>
      ) : (
        <div className="grid gap-3 lg:grid-cols-2 2xl:grid-cols-3 items-start">
          {senders.map((s) => (
            <div key={s.id} className="surface p-4">
              {editingId === s.id ? (
                <div className="space-y-3">
                  <div>
                    <label className="block text-xs font-medium mb-1">Display name</label>
                    <input
                      type="text"
                      value={editForm.name ?? ''}
                      onChange={(e) => setEditForm({ ...editForm, name: e.target.value })}
                      className="input w-full"
                    />
                  </div>
                  <label className="flex items-center gap-2 text-sm cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={!!editForm.is_default}
                      onChange={(e) => setEditForm({ ...editForm, is_default: e.target.checked })}
                      className="rounded border-input text-primary"
                    />
                    Set as default sender
                  </label>
                  <div className="flex gap-2 pt-1">
                    <button
                      onClick={() => updateMutation.mutate({ id: s.id, data: editForm })}
                      disabled={updateMutation.isPending}
                      className="button-primary flex items-center gap-1.5 rounded-lg px-4 py-1.5 text-xs font-medium transition-colors disabled:opacity-60"
                    >
                      <Save size={12} />
                      {updateMutation.isPending ? 'Saving…' : 'Save'}
                    </button>
                    <button
                      onClick={() => { setEditingId(null); setEditForm({}) }}
                      className="flex items-center gap-1.5 text-xs border border-border text-foreground rounded-lg px-4 py-1.5 font-medium hover:bg-muted transition-colors"
                    >
                      <X size={12} />
                      Cancel
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex items-center justify-between">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-medium text-sm">{s.name}</span>
                      {s.is_default && (
                        <span className="text-xs badge-subtle px-2 py-0.5 rounded-full font-medium">default</span>
                      )}
                    </div>
                    <div className="text-xs text-muted-foreground mt-0.5">{s.email}</div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => handleTest(s.id)}
                      disabled={testingId === s.id}
                      className="flex items-center gap-1.5 text-xs border border-border rounded-lg px-3 py-1.5 hover:bg-muted transition-colors disabled:opacity-60"
                    >
                      {testingId === s.id ? <Loader2 size={12} className="animate-spin" /> : <CheckCircle size={12} className="text-primary" />}
                      Test
                    </button>
                    <button
                      onClick={() => handleReconnect(s)}
                      disabled={isConnecting}
                      className="flex items-center gap-1.5 text-xs border border-border rounded-lg px-3 py-1.5 hover:bg-muted transition-colors disabled:opacity-60"
                      title="Re-authorize this Gmail account (e.g. if the token expired)"
                    >
                      <RefreshCw size={12} className="text-muted-foreground" />
                      Reconnect
                    </button>
                    <button
                      onClick={() => { setEditingId(s.id); setEditForm({ name: s.name, is_default: s.is_default }) }}
                      className="flex items-center gap-1.5 text-xs border border-border rounded-lg px-3 py-1.5 hover:bg-muted transition-colors"
                    >
                      <Pencil size={12} className="text-muted-foreground" />
                      Edit
                    </button>
                    <button
                      onClick={() => handleDelete(s.id)}
                      disabled={deleteMutation.isPending}
                      className="flex items-center gap-1.5 text-xs delete-button rounded-lg px-3 py-1.5 transition-colors disabled:opacity-60"
                    >
                      <Trash2 size={12} />
                      Delete
                    </button>
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
