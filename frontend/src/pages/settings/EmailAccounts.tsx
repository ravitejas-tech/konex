import { useEffect, useId, useState, type FormEvent } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import { AlertCircle, Mail, Pencil, Plus, RefreshCw, Send, Star, Trash2 } from 'lucide-react'
import {
  GMAIL_ERRORS, deleteEmailAccount, gmailConnectUrl, listEmailAccounts, testEmailAccount, updateEmailAccount,
} from '../../api/accounts'
import { Avatar, Button, Card, CheckRow, EmptyState, PageHeader, Sheet, Skeleton, StatusPill, TextField } from '../../components/ui'
import { apiMessage } from '../../lib/apiMessage'
import { confirmToast } from '../../lib/confirmToast'
import { useAuthStore } from '../../store/auth'
import type { EmailAccount } from '../../types'

export default function EmailAccounts() {
  const qc = useQueryClient()
  const user = useAuthStore((state) => state.user)
  const [params, setParams] = useSearchParams()
  const [connectOpen, setConnectOpen] = useState(false)
  const [renaming, setRenaming] = useState<EmailAccount | null>(null)
  const [reconnectingId, setReconnectingId] = useState<string | null>(null)

  const accountsQuery = useQuery({ queryKey: ['accounts'], queryFn: listEmailAccounts })
  const accounts = accountsQuery.data ?? []

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['accounts'] })
    void qc.invalidateQueries({ queryKey: ['campaigns'] })
    void qc.invalidateQueries({ queryKey: ['overview'] })
  }

  useEffect(() => {
    const connected = params.get('connected')
    const error = params.get('error')
    if (connected === null && error === null) return
    if (connected === 'true') {
      toast.success('Gmail connected', { id: 'gmail-connect' })
      void qc.invalidateQueries({ queryKey: ['accounts'] })
      void qc.invalidateQueries({ queryKey: ['overview'] })
    } else if (error) {
      toast.error(GMAIL_ERRORS[error] ?? "Couldn't connect Gmail", { id: 'gmail-connect' })
    }
    setParams(
      (current) => {
        const updated = new URLSearchParams(current)
        updated.delete('connected')
        updated.delete('error')
        return updated
      },
      { replace: true },
    )
  }, [params, setParams, qc])

  const testMutation = useMutation({
    mutationFn: (account: EmailAccount) => testEmailAccount(account.id),
    onSuccess: () => toast.success(user?.email ? `Test email sent to ${user.email}` : 'Test email sent'),
    onError: (error) => toast.error(apiMessage(error, "Couldn't send the test email")),
  })

  const defaultMutation = useMutation({
    mutationFn: (account: EmailAccount) => updateEmailAccount(account.id, { is_default: true }),
    onSuccess: (_, account) => {
      toast.success(`${account.email} is now the default`)
      refresh()
    },
    onError: (error) => toast.error(apiMessage(error, "Couldn't change the default account")),
  })

  const removeMutation = useMutation({
    mutationFn: (account: EmailAccount) => deleteEmailAccount(account.id),
    onSuccess: () => {
      toast.success('Email account removed')
      refresh()
    },
    onError: (error) => toast.error(apiMessage(error, "Couldn't remove the email account")),
  })

  const reconnect = async (account: EmailAccount) => {
    setReconnectingId(account.id)
    try {
      const url = await gmailConnectUrl({ name: account.name, isDefault: account.is_default, accountId: account.id })
      window.location.assign(url)
    } catch (error) {
      toast.error(apiMessage(error, "Couldn't open Google sign-in"))
      setReconnectingId(null)
    }
  }

  const remove = (account: EmailAccount) => {
    confirmToast({
      message: `Remove ${account.email}? Campaigns can't send from it any more until it's connected again.`,
      confirmText: 'Remove',
      onConfirm: () => removeMutation.mutate(account),
    })
  }

  const empty = accountsQuery.isSuccess && accounts.length === 0

  return (
    <>
      <PageHeader
        title="Email accounts"
        subtitle="Campaigns are sent from these Gmail accounts"
        back="/settings"
        actions={
          !empty && accountsQuery.isSuccess ? (
            <Button icon={Plus} onClick={() => setConnectOpen(true)} className="hidden md:inline-flex">Connect Gmail</Button>
          ) : undefined
        }
      />

      {accountsQuery.isLoading ? (
        <Skeleton rows={2} height={170} />
      ) : accountsQuery.isError ? (
        <EmptyState
          icon={AlertCircle}
          tone="rose"
          title="Couldn't load email accounts"
          body={apiMessage(accountsQuery.error, 'Check your connection and try again.')}
          action={<Button icon={RefreshCw} onClick={() => accountsQuery.refetch()}>Retry</Button>}
        />
      ) : empty ? (
        <EmptyState
          icon={Mail}
          tone="mint"
          title="Connect your Gmail to start sending"
          body="Sign in with Google and pick the account your campaigns should come from."
          action={<Button icon={Plus} onClick={() => setConnectOpen(true)}>Connect Gmail</Button>}
        />
      ) : (
        <>
          <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
            {accounts.map((account) => {
              const testing = testMutation.isPending && testMutation.variables?.id === account.id
              const makingDefault = defaultMutation.isPending && defaultMutation.variables?.id === account.id
              const removing = removeMutation.isPending && removeMutation.variables?.id === account.id
              const opening = reconnectingId === account.id
              return (
                <Card key={account.id} className="flex flex-col gap-3.5">
                  <div className="flex items-center gap-3">
                    <Avatar name={account.name || account.email} size={48} />
                    <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <span className="truncate text-base font-extrabold">{account.name || account.email}</span>
                      <span className="truncate text-[13px] text-muted-foreground">{account.email}</span>
                      {(account.is_default || account.needs_reconnect) && (
                        <span className="mt-1 flex flex-wrap gap-1.5">
                          {account.is_default && <StatusPill tone="mint">Default</StatusPill>}
                          {account.needs_reconnect && <StatusPill tone="rose">Needs reconnecting</StatusPill>}
                        </span>
                      )}
                    </div>
                  </div>

                  {account.needs_reconnect && (
                    <>
                      <p className="text-[13px] leading-relaxed text-muted-foreground">
                        Google stopped accepting this connection. Reconnect to keep sending from this address.
                      </p>
                      <Button variant="accent" block icon={RefreshCw} disabled={opening} onClick={() => reconnect(account)}>
                        {opening ? 'Opening Google…' : 'Reconnect Gmail'}
                      </Button>
                    </>
                  )}

                  <div className="grid grid-cols-2 gap-2.5">
                    <Button
                      variant="secondary"
                      icon={Send}
                      disabled={testing || account.needs_reconnect}
                      onClick={() => testMutation.mutate(account)}
                    >
                      {testing ? 'Sending…' : 'Send test'}
                    </Button>
                    <Button variant="secondary" icon={Pencil} onClick={() => setRenaming(account)}>Rename</Button>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {!account.is_default && (
                      <Button variant="ghost" size="sm" icon={Star} disabled={makingDefault} onClick={() => defaultMutation.mutate(account)}>
                        {makingDefault ? 'Saving…' : 'Make default'}
                      </Button>
                    )}
                    {!account.needs_reconnect && (
                      <Button variant="ghost" size="sm" icon={RefreshCw} disabled={opening} onClick={() => reconnect(account)}>
                        {opening ? 'Opening Google…' : 'Reconnect'}
                      </Button>
                    )}
                    <span className="flex-1" />
                    <Button variant="danger" size="sm" icon={Trash2} disabled={removing} onClick={() => remove(account)}>
                      {removing ? 'Removing…' : 'Remove'}
                    </Button>
                  </div>
                </Card>
              )
            })}
          </div>

          <Button size="lg" block icon={Plus} onClick={() => setConnectOpen(true)} className="md:hidden">
            Connect a Gmail account
          </Button>
        </>
      )}

      {connectOpen && (
        <ConnectSheet
          defaultName={user?.name ?? ''}
          defaultIsDefault={accounts.length === 0}
          onClose={() => setConnectOpen(false)}
        />
      )}

      {renaming && (
        <RenameSheet
          account={renaming}
          onClose={() => setRenaming(null)}
          onSaved={() => {
            setRenaming(null)
            refresh()
          }}
        />
      )}
    </>
  )
}

function ConnectSheet({ defaultName, defaultIsDefault, onClose }: { defaultName: string; defaultIsDefault: boolean; onClose: () => void }) {
  const formId = useId()
  const [name, setName] = useState(defaultName)
  const [isDefault, setIsDefault] = useState(defaultIsDefault)
  const [error, setError] = useState('')
  const [opening, setOpening] = useState(false)

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (!name.trim()) {
      setError('Enter the name people see')
      return
    }
    setError('')
    setOpening(true)
    try {
      const url = await gmailConnectUrl({ name: name.trim(), isDefault })
      window.location.assign(url)
    } catch (err) {
      toast.error(apiMessage(err, "Couldn't open Google sign-in"))
      setOpening(false)
    }
  }

  return (
    <Sheet
      open
      onClose={onClose}
      title="Connect Gmail"
      footer={
        <>
          <Button variant="secondary" size="lg" onClick={onClose}>Cancel</Button>
          <Button type="submit" form={formId} size="lg" className="flex-1" disabled={opening}>
            {opening ? 'Opening Google…' : 'Continue to Google'}
          </Button>
        </>
      }
    >
      <form id={formId} noValidate onSubmit={submit} className="flex flex-col gap-2">
        <TextField
          label="Name people see"
          hint="Shown as the sender name on your emails"
          value={name}
          error={error}
          onChange={(event) => setName(event.target.value)}
        />
        <CheckRow
          checked={isDefault}
          onChange={setIsDefault}
          title="Make this the default"
          subtitle="New campaigns send from it unless you pick another"
        />
        <p className="text-[13px] leading-relaxed text-muted-foreground">
          Google opens next. Sign in with the Gmail account you want to send from.
        </p>
      </form>
    </Sheet>
  )
}

function RenameSheet({ account, onClose, onSaved }: { account: EmailAccount; onClose: () => void; onSaved: () => void }) {
  const formId = useId()
  const [name, setName] = useState(account.name)
  const [error, setError] = useState('')
  const mutation = useMutation({
    mutationFn: (next: string) => updateEmailAccount(account.id, { name: next }),
    onSuccess: () => {
      toast.success('Name saved')
      onSaved()
    },
    onError: (err) => toast.error(apiMessage(err, "Couldn't save the name")),
  })

  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (!name.trim()) {
      setError('Enter the name people see')
      return
    }
    setError('')
    mutation.mutate(name.trim())
  }

  return (
    <Sheet
      open
      onClose={onClose}
      title="Rename email account"
      footer={
        <>
          <Button variant="secondary" size="lg" onClick={onClose}>Cancel</Button>
          <Button type="submit" form={formId} size="lg" className="flex-1" disabled={mutation.isPending}>
            {mutation.isPending ? 'Saving…' : 'Save name'}
          </Button>
        </>
      }
    >
      <form id={formId} noValidate onSubmit={submit} className="flex flex-col gap-2">
        <TextField
          label="Name people see"
          hint={`Sender name for ${account.email}`}
          value={name}
          error={error}
          onChange={(event) => setName(event.target.value)}
        />
      </form>
    </Sheet>
  )
}
