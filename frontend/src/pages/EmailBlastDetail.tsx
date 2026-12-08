import { useState } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import { Send, Eye, ChevronLeft, RefreshCw, FlaskConical, CheckCircle2, XCircle } from 'lucide-react'
import api from '../api/client'
import type { EmailBlast, EmailBlastLead } from '../types'
import { confirmToast } from '../lib/confirmToast'

type PocketBaseEmailBlast = Omit<EmailBlast, 'id' | 'sender_account_id'> & {
  id: string
  sender_account_id?: string
}
type PocketBaseEmailBlastLead = Omit<EmailBlastLead, 'id'> & { id: string }

export default function EmailBlastDetail() {
  const { id } = useParams()
  const navigate = useNavigate()
  const qc = useQueryClient()
  const [showBody, setShowBody] = useState(false)

  const { data: blast, isLoading } = useQuery<PocketBaseEmailBlast>({
    queryKey: ['email-blast', id],
    queryFn: () => api.get(`/email-blasts/${id}`).then((r) => r.data),
    refetchInterval: (query) =>
      query.state.data?.status === 'sending' ? 3000 : false,
  })

  const { data: leads } = useQuery<PocketBaseEmailBlastLead[]>({
    queryKey: ['email-blast-leads', id],
    queryFn: () => api.get(`/email-blasts/${id}/leads`).then((r) => r.data),
    refetchInterval: blast?.status === 'sending' ? 3000 : false,
  })

  const sendMutation = useMutation({
    mutationFn: (dry_run: boolean) =>
      api.post('/email/send', { campaign_id: id, dry_run }),
    onSuccess: (_data, dry_run) => {
      if (dry_run) {
        toast.success(`Dry run complete — ${blast?.total_recipients} recipients verified. No emails sent.`, { duration: 5000 })
      } else {
        toast.success('Email blast is sending!')
      }
      qc.invalidateQueries({ queryKey: ['email-blast', id] })
    },
    onError: (err: any) => toast.error(err?.response?.data?.detail ?? err?.response?.data?.message ?? 'Failed to start blast'),
  })

  const rerunMutation = useMutation({
    mutationFn: () =>
      api.post('/email/send', { campaign_id: id, dry_run: false, rerun: true }),
    onSuccess: () => {
      toast.success('Rerun started — sending to all recipients again.')
      qc.invalidateQueries({ queryKey: ['email-blast', id] })
      qc.invalidateQueries({ queryKey: ['email-blast-leads', id] })
    },
    onError: (err: any) => toast.error(err?.response?.data?.detail ?? err?.response?.data?.message ?? 'Failed to rerun blast'),
  })

  const statusOverrideMutation = useMutation({
    mutationFn: (status: string) =>
      api.patch(`/email-blasts/${id}/status`, { status }),
    onSuccess: (_data, status) => {
      toast.success(`Blast marked as ${status}`)
      qc.invalidateQueries({ queryKey: ['email-blast', id] })
      qc.invalidateQueries({ queryKey: ['email-blasts'] })
    },
    onError: (err: any) => toast.error(err?.response?.data?.detail ?? err?.response?.data?.message ?? 'Failed to update status'),
  })

  if (isLoading) return <div className="py-20 text-center text-sm text-muted-foreground">Loading…</div>
  if (!blast) return <div className="py-20 text-center text-sm text-muted-foreground">Email blast not found</div>

  const canSend = blast.status === 'draft'
  const canRerun = blast.status === 'completed' || blast.status === 'failed'
  const isSending = blast.status === 'sending'
  const isPending = sendMutation.isPending

  const successRate =
    blast.total_recipients > 0
      ? Math.round((blast.total_sent / blast.total_recipients) * 100)
      : 0

  return (
    <div className="max-w-6xl">
      {/* Back */}
      <button onClick={() => navigate('/email-blasts')}
        className="flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground mb-6 transition-colors">
        <ChevronLeft size={15} /> Email Blasts
      </button>

      {/* Header */}
      <div className="flex items-start justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold">{blast.name}</h1>
          <p className="text-sm text-muted-foreground mt-0.5">{blast.subject}</p>
        </div>
        <StatusBadge status={blast.status} />
      </div>

      {/* Stats */}
      <div className="grid grid-cols-4 gap-4 mb-6">
        {[
          { label: 'Recipients', value: blast.total_recipients },
          { label: 'Sent', value: blast.total_sent, color: 'text-primary' },
          { label: 'Failed', value: blast.total_failed, color: 'text-destructive' },
          { label: 'Success rate', value: `${successRate}%`, color: 'text-primary' },
        ].map(({ label, value, color }) => (
          <div key={label} className="surface p-4">
            <div className={`text-2xl font-bold ${color ?? ''}`}>{value}</div>
            <div className="text-xs text-muted-foreground mt-0.5">{label}</div>
          </div>
        ))}
      </div>

      {/* Actions */}
      {canSend && (
        <div className="surface p-5 mb-6">
          <h2 className="font-semibold text-sm mb-1">Send blast</h2>
          <p className="text-xs text-muted-foreground mb-4">
            Test first to verify recipients, then send for real when ready.
          </p>
          <div className="flex items-center gap-3">
            <button
              onClick={() => sendMutation.mutate(true)}
              disabled={isPending}
              className="flex items-center gap-2 border border-border bg-card text-muted-foreground rounded-lg px-4 py-2 text-sm font-medium transition-colors disabled:opacity-50"
            >
              <FlaskConical size={14} className="text-muted-foreground" />
              {isPending ? 'Running…' : 'Test (dry run)'}
            </button>

            <span className="text-border text-sm">|</span>

            <button
              onClick={() => {
                confirmToast({
                  message: `Send live emails to ${blast.total_recipients} recipients?`,
                  confirmText: 'Send Emails',
                  variant: 'warning',
                  onConfirm: () => sendMutation.mutate(false),
                })
              }}
              disabled={isPending}
              className="flex items-center gap-2 button-primary rounded-lg px-5 py-2 text-sm font-medium transition-colors disabled:opacity-50"
            >
              <Send size={14} />
              {isPending ? 'Starting…' : `Send to ${blast.total_recipients} recipients`}
            </button>
          </div>
          <p className="text-xs text-muted-foreground mt-3">
            <span className="font-medium text-muted-foreground">Dry run</span> — verifies your recipient list and email body in the logs. Does not send any emails and does not update any stats.
          </p>
        </div>
      )}

      {canRerun && (
        <div className="rounded-xl bg-card border border-border p-4 mb-6 flex items-center gap-3 text-sm">
          {blast.status === 'failed' ? (
            <XCircle size={15} className="shrink-0 text-destructive" />
          ) : (
            <CheckCircle2 size={15} className="shrink-0 text-primary" />
          )}
          <span>
            {blast.status === 'failed' ? 'Blast failed' : 'Blast completed'} — <strong>{blast.total_sent}</strong> sent
            {blast.total_failed > 0 && <>, <strong className="text-destructive">{blast.total_failed}</strong> failed</>}
            {blast.sent_at && <span className="text-primary"> · {new Date(blast.sent_at).toLocaleString()}</span>}
          </span>
          <button
            onClick={() => {
              confirmToast({
                message: `Rerun live emails to ALL ${blast.total_recipients} recipients again?`,
                confirmText: 'Rerun Blast',
                variant: 'warning',
                onConfirm: () => rerunMutation.mutate(),
              })
            }}
            disabled={rerunMutation.isPending}
            className="ml-auto flex items-center gap-2 border border-border bg-card text-foreground rounded-lg px-3 py-1.5 text-xs font-medium transition-colors hover:bg-muted disabled:opacity-50"
          >
            <RefreshCw size={13} />
            {rerunMutation.isPending ? 'Starting…' : 'Rerun'}
          </button>
        </div>
      )}

      {isSending && (
        <div className="bg-card border border-primary rounded-xl p-5 mb-6">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
              <RefreshCw size={14} className="animate-spin text-primary" />
              Sending in progress…
            </div>
            <div className="flex items-center gap-3">
              <span className="text-xs text-muted-foreground">Auto-refreshing every 3s</span>
              <span className="text-border">|</span>
              <span className="text-xs text-muted-foreground">Stuck?</span>
              <button
                onClick={() => {
                  confirmToast({
                    message: 'Mark this blast as completed manually?',
                    confirmText: 'Mark Completed',
                    variant: 'info',
                    onConfirm: () => statusOverrideMutation.mutate('completed'),
                  })
                }}
                disabled={statusOverrideMutation.isPending}
                className="text-xs text-primary hover:brightness-110 font-medium disabled:opacity-50"
              >
                Mark completed
              </button>
              <button
                onClick={() => {
                  confirmToast({
                    message: 'Mark this blast as failed manually?',
                    confirmText: 'Mark Failed',
                    variant: 'danger',
                    onConfirm: () => statusOverrideMutation.mutate('failed'),
                  })
                }}
                disabled={statusOverrideMutation.isPending}
                className="text-xs text-destructive hover:brightness-110 font-medium disabled:opacity-50"
              >
                Mark failed
              </button>
            </div>
          </div>

          <div className="w-full bg-muted rounded-full h-2.5 mb-3 overflow-hidden">
            <div
              className="bg-primary h-2.5 rounded-full transition-all duration-700"
              style={{
                width: blast.total_recipients > 0
                  ? `${Math.round(((blast.total_sent + blast.total_failed) / blast.total_recipients) * 100)}%`
                  : '0%',
              }}
            />
          </div>

          <div className="flex items-center gap-6 text-sm">
            <span className="text-muted-foreground">
              <span className="font-semibold text-foreground">{blast.total_sent + blast.total_failed}</span>
              {' / '}
              <span className="font-semibold text-foreground">{blast.total_recipients}</span>
              {' processed'}
            </span>
            <span className="flex items-center gap-1 text-primary">
              <CheckCircle2 size={13} />
              <span className="font-semibold">{blast.total_sent}</span> sent
            </span>
            {blast.total_failed > 0 && (
              <span className="flex items-center gap-1 text-destructive">
                <XCircle size={13} />
                <span className="font-semibold">{blast.total_failed}</span> failed
              </span>
            )}
            <span className="ml-auto text-primary font-semibold text-xs">
              {blast.total_recipients > 0
                ? `${Math.round(((blast.total_sent + blast.total_failed) / blast.total_recipients) * 100)}%`
                : '0%'}
            </span>
          </div>
        </div>
      )}

      {/* Email body preview */}
      <div className="surface mb-6">
        <div className="flex items-center justify-between px-5 py-4 border-b border-border">
          <h2 className="font-semibold text-sm">Email body</h2>
          <button onClick={() => setShowBody(!showBody)}
            className="flex items-center gap-1 text-xs text-primary hover:underline">
            <Eye size={12} />
            {showBody ? 'Hide' : 'Preview'}
          </button>
        </div>
        {showBody && (
          <iframe
            srcDoc={blast.body_html.replace('{name}', 'Sample Name')}
            className="w-full h-[500px]"
            sandbox="allow-same-origin"
            title="Email preview"
          />
        )}
        {!showBody && (
          <div className="px-5 py-4 text-xs text-muted-foreground">Click "Preview" to render the email body.</div>
        )}
      </div>

      {/* Recipients table */}
      <div className="surface">
        <div className="px-5 py-4 border-b border-border">
          <h2 className="font-semibold text-sm">Recipients ({leads?.length ?? 0})</h2>
        </div>
        {!leads?.length ? (
          <div className="py-10 text-center text-sm text-muted-foreground">No recipients</div>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-muted-foreground border-b border-border">
                <th className="px-5 py-3 font-medium">Name</th>
                <th className="px-5 py-3 font-medium">Email</th>
                <th className="px-5 py-3 font-medium">Status</th>
                <th className="px-5 py-3 font-medium">Sent at</th>
              </tr>
            </thead>
            <tbody>
              {leads.map((lead) => (
                <tr key={lead.id} className="border-b last:border-0 border-border table-row-hover">
                  <td className="px-5 py-2.5">{lead.name}</td>
                  <td className="px-5 py-2.5 text-muted-foreground">{lead.email}</td>
                  <td className="px-5 py-2.5">
                    {lead.sent ? (
                      <span className="text-xs text-primary font-medium">✓ Sent</span>
                    ) : lead.failed ? (
                      <span className="text-xs text-destructive" title={lead.error_message ?? ''}>✗ Failed</span>
                    ) : (
                      <span className="text-xs text-muted-foreground">Pending</span>
                    )}
                  </td>
                  <td className="px-5 py-2.5 text-muted-foreground text-xs">
                    {lead.sent_at ? new Date(lead.sent_at).toLocaleString() : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  )
}

function StatusBadge({ status }: { status: string }) {
  const styles: Record<string, string> = {
    draft: 'bg-muted text-muted-foreground',
    sending: 'chip-primary',
    completed: 'chip-accent',
    failed: 'chip-destructive',
  }
  return (
    <span className={`text-sm px-3 py-1 rounded-full font-medium ${styles[status] ?? styles.draft}`}>
      {status}
    </span>
  )
}
