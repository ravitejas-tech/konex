import { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import {
  Plus, Trash2, RefreshCw, ShieldCheck, ShieldAlert, Shield,
  CheckCircle2, XCircle, AlertCircle, Loader2,
} from 'lucide-react'
import { checkDomain, createDomain, deleteDomain, listDomains, type PocketBaseDomain } from '../api/domains'
import { confirmToast } from '../lib/confirmToast'

// ── helpers ──────────────────────────────────────────────────────────────────

function scoreColor(score?: number) {
  if (score == null) return 'text-muted-foreground'
  if (score >= 75) return 'text-emerald-500'
  if (score >= 50) return 'text-amber-500'
  return 'text-red-500'
}

function scoreBg(score?: number) {
  if (score == null) return 'bg-muted'
  if (score >= 75) return 'bg-emerald-500'
  if (score >= 50) return 'bg-amber-500'
  return 'bg-red-500'
}

function ScoreBar({ score }: { score?: number }) {
  if (score == null)
    return <span className="text-xs text-muted-foreground italic">Not checked</span>
  return (
    <div className="flex items-center gap-2">
      <div className="flex-1 bg-muted rounded-full h-1.5 overflow-hidden">
        <div
          className={`h-1.5 rounded-full transition-all ${scoreBg(score)}`}
          style={{ width: `${score}%` }}
        />
      </div>
      <span className={`text-xs font-semibold tabular-nums ${scoreColor(score)}`}>{score}/100</span>
    </div>
  )
}

type CheckStatus = 'pass' | 'missing' | 'fail' | undefined

function StatusBadge({ label, status }: { label: string; status: CheckStatus }) {
  const cfg: Record<string, { icon: JSX.Element; cls: string }> = {
    pass:    { icon: <CheckCircle2 size={11} />, cls: 'text-emerald-600 bg-emerald-50 border-emerald-200' },
    missing: { icon: <AlertCircle  size={11} />, cls: 'text-amber-600 bg-amber-50 border-amber-200' },
    fail:    { icon: <XCircle      size={11} />, cls: 'text-red-600 bg-red-50 border-red-200' },
  }
  const style = status ? cfg[status] : { icon: <AlertCircle size={11} />, cls: 'text-muted-foreground bg-muted border-border' }

  return (
    <span className={`inline-flex items-center gap-1 text-xs font-medium border rounded-full px-2 py-0.5 ${style.cls}`}>
      {style.icon}
      {label}:{' '}
      <span className="font-semibold">{status ?? '—'}</span>
    </span>
  )
}

// ── Main page ─────────────────────────────────────────────────────────────────

interface DomainForm {
  domain: string
  dkim_selector: string
}

const emptyForm = (): DomainForm => ({ domain: '', dkim_selector: 'google' })

export default function Domains() {
  const qc = useQueryClient()
  const [showForm, setShowForm] = useState(false)
  const [form, setForm] = useState<DomainForm>(emptyForm())
  const [checkingId, setCheckingId] = useState<string | null>(null)

  const { data: domains = [], isLoading, isError } = useQuery<PocketBaseDomain[]>({
    queryKey: ['domains'],
    queryFn: listDomains,
  })

  const createMutation = useMutation({
    mutationFn: (data: DomainForm) => createDomain(data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['domains'] })
      toast.success('Domain added')
      setForm(emptyForm())
      setShowForm(false)
    },
    onError: (error: unknown) => {
      const msg = error instanceof Error ? error.message : 'Failed to add domain'
      toast.error(msg)
    },
  })

  const deleteMutation = useMutation({
    mutationFn: deleteDomain,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['domains'] })
      toast.success('Domain removed')
    },
    onError: (error) => toast.error(error instanceof Error ? error.message : 'Failed to remove domain'),
  })

  const handleCheck = async (id: string) => {
    setCheckingId(id)
    try {
      await checkDomain(id)
      qc.invalidateQueries({ queryKey: ['domains'] })
      toast.success('Reputation check complete')
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : 'Check failed'
      toast.error(msg)
    } finally {
      setCheckingId(null)
    }
  }

  const handleDelete = (id: string, domain: string) => {
    confirmToast({ message: `Remove domain "${domain}"?`, onConfirm: () => deleteMutation.mutate(id) })
  }

  const f = (field: keyof DomainForm) => ({
    value: form[field],
    onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
      setForm({ ...form, [field]: e.target.value }),
  })

  return (
    <div>
      {/* Header */}
      <div className="mb-6 flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold">Domain Reputation</h1>
          <p className="text-sm text-muted-foreground mt-0.5">
            Monitor your sending domains — SPF, DKIM, DMARC and blacklist health
          </p>
        </div>
        <button
          onClick={() => setShowForm(!showForm)}
          className="flex items-center gap-1.5 button-primary rounded-lg px-4 py-2 text-sm font-medium transition-colors"
        >
          <Plus size={14} />
          Add domain
        </button>
      </div>

      {/* Add form */}
      {showForm && (
        <div className="surface p-6 mb-6 space-y-4 max-w-xl">
          <h2 className="font-semibold text-sm">Register a sending domain</h2>
          <p className="text-xs text-muted-foreground">
            Enter the domain used in your sender email addresses (e.g.{' '}
            <span className="font-mono">acme.com</span>). We'll run DNS checks to
            verify SPF, DKIM, DMARC publication and blacklist status.
          </p>
          <div className="grid grid-cols-2 gap-4">
            <InputField
              label="Domain"
              placeholder="acme.com"
              {...f('domain')}
              required
            />
            <InputField
              label="DKIM selector"
              placeholder="google"
              {...f('dkim_selector')}
            />
          </div>
          <p className="text-xs text-muted-foreground -mt-1">
            For Gmail / Google Workspace senders the DKIM selector is{' '}
            <span className="font-mono">google</span>. For other providers check
            your DNS or email provider dashboard.
          </p>
          <div className="flex gap-3 pt-1">
            <button
              onClick={() => createMutation.mutate(form)}
              disabled={createMutation.isPending || !form.domain.trim()}
              className="button-primary rounded-lg px-5 py-2 text-sm font-medium transition-colors disabled:opacity-60"
            >
              {createMutation.isPending ? 'Saving…' : 'Add domain'}
            </button>
            <button
              onClick={() => { setShowForm(false); setForm(emptyForm()) }}
              className="border border-border text-foreground rounded-lg px-5 py-2 text-sm font-medium hover:bg-muted transition-colors"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* Domain cards */}
      {isLoading ? (
        <div className="text-sm text-muted-foreground py-8 text-center">Loading…</div>
      ) : isError ? (
        <div role="alert" className="surface py-12 text-center text-sm text-destructive">
          Unable to load domain reputation records from PocketBase.
        </div>
      ) : domains.length === 0 ? (
        <div className="surface p-10 text-center">
          <Shield size={32} className="mx-auto text-muted-foreground mb-3" />
          <p className="text-sm font-medium text-muted-foreground">No domains registered yet</p>
          <p className="text-xs text-muted-foreground mt-1">
            Add your sending domain above to run reputation checks
          </p>
        </div>
      ) : (
        <div className="grid gap-3 lg:grid-cols-2 2xl:grid-cols-3 items-start">
          {domains.map((d) => {
            const isGood = d.health_score != null && d.health_score >= 75
            const isChecking = checkingId === d.id

            return (
              <div key={d.id} className="surface p-5">
                {/* Top row */}
                <div className="flex items-start justify-between gap-4 mb-4">
                  <div className="flex items-center gap-2">
                    {d.health_score == null ? (
                      <Shield size={18} className="text-muted-foreground shrink-0 mt-0.5" />
                    ) : isGood ? (
                      <ShieldCheck size={18} className="text-emerald-500 shrink-0 mt-0.5" />
                    ) : (
                      <ShieldAlert size={18} className="text-amber-500 shrink-0 mt-0.5" />
                    )}
                    <div>
                      <span className="font-semibold text-sm">{d.domain}</span>
                      <span className="ml-2 text-xs text-muted-foreground font-mono">
                        DKIM selector: {d.dkim_selector}
                      </span>
                    </div>
                  </div>

                  {/* Actions */}
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      onClick={() => handleCheck(d.id)}
                      disabled={isChecking}
                      className="flex items-center gap-1.5 text-xs border border-border rounded-lg px-3 py-1.5 hover:bg-muted transition-colors disabled:opacity-60"
                    >
                      {isChecking ? (
                        <Loader2 size={12} className="animate-spin" />
                      ) : (
                        <RefreshCw size={12} className="text-primary" />
                      )}
                      {isChecking ? 'Checking…' : 'Run checks'}
                    </button>
                    <button
                      onClick={() => handleDelete(d.id, d.domain)}
                      disabled={deleteMutation.isPending}
                      className="flex items-center gap-1.5 text-xs delete-button rounded-lg px-3 py-1.5 transition-colors disabled:opacity-60"
                    >
                      <Trash2 size={12} />
                      Remove
                    </button>
                  </div>
                </div>

                {/* Score bar */}
                <div className="mb-4">
                  <div className="text-xs text-muted-foreground mb-1.5 font-medium">Health score</div>
                  <ScoreBar score={d.health_score} />
                </div>

                {/* Status badges */}
                {d.spf_status || d.dkim_status || d.dmarc_status || d.is_blacklisted != null ? (
                  <div className="flex flex-wrap gap-2 mb-3">
                    <StatusBadge label="SPF" status={d.spf_status as any} />
                    <StatusBadge label="DKIM" status={d.dkim_status as any} />
                    <StatusBadge label="DMARC" status={d.dmarc_status as any} />
                    {d.is_blacklisted != null && (
                      <span
                        className={`inline-flex items-center gap-1 text-xs font-medium border rounded-full px-2 py-0.5 ${
                          d.is_blacklisted
                            ? 'text-red-600 bg-red-50 border-red-200'
                            : 'text-emerald-600 bg-emerald-50 border-emerald-200'
                        }`}
                      >
                        {d.is_blacklisted ? <XCircle size={11} /> : <CheckCircle2 size={11} />}
                        Blacklist:{' '}
                        <span className="font-semibold">
                          {d.is_blacklisted ? 'listed' : 'clean'}
                        </span>
                      </span>
                    )}
                  </div>
                ) : null}

                {/* Record details */}
                {(d.spf_record || d.dmarc_record || d.blacklists_found) && (
                  <div className="space-y-1.5 pt-2 border-t border-border">
                    {d.spf_record && (
                      <RecordRow label="SPF" value={d.spf_record} />
                    )}
                    {d.dmarc_record && (
                      <RecordRow label="DMARC" value={d.dmarc_record} />
                    )}
                    {d.blacklists_found && (
                      <RecordRow label="Listed on" value={d.blacklists_found} danger />
                    )}
                  </div>
                )}

                {/* Last checked */}
                {d.last_checked_at && (
                  <div className="text-xs text-muted-foreground mt-3">
                    Last checked:{' '}
                    {new Date(d.last_checked_at).toLocaleString(undefined, {
                      dateStyle: 'medium',
                      timeStyle: 'short',
                    })}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}

      {/* Guidance panel */}
      <div className="mt-8 surface p-5">
        <h3 className="text-sm font-semibold mb-3 flex items-center gap-2">
          <ShieldCheck size={15} className="text-primary" />
          How to get a perfect score
        </h3>
        <div className="space-y-2 text-xs text-muted-foreground">
          <GuidanceRow
            label="SPF"
            desc='Publish a TXT record at your domain root. Example: "v=spf1 include:_spf.google.com ~all"'
          />
          <GuidanceRow
            label="DKIM"
            desc="Enable DKIM signing in Google Workspace (Admin → Apps → Google Workspace → Gmail → Authenticate email). The selector is usually 'google'."
          />
          <GuidanceRow
            label="DMARC"
            desc='Publish a TXT record at _dmarc.yourdomain.com. Start permissive: "v=DMARC1; p=none; rua=mailto:dmarc@yourdomain.com"'
          />
          <GuidanceRow
            label="Blacklist"
            desc="Keep bounce rates below 2% and spam complaints below 0.1%. Use opt-in lists only and honour unsubscribes."
          />
        </div>
      </div>
    </div>
  )
}

// ── Sub-components ────────────────────────────────────────────────────────────

function RecordRow({ label, value, danger = false }: { label: string; value: string; danger?: boolean }) {
  return (
    <div className="flex gap-2 items-start text-xs">
      <span className={`shrink-0 font-medium ${danger ? 'text-red-500' : 'text-muted-foreground'}`}>
        {label}:
      </span>
      <span className={`font-mono break-all ${danger ? 'text-red-600' : 'text-foreground'}`}>
        {value}
      </span>
    </div>
  )
}

function GuidanceRow({ label, desc }: { label: string; desc: string }) {
  return (
    <div className="flex gap-2">
      <span className="shrink-0 w-12 font-semibold text-foreground">{label}</span>
      <span>{desc}</span>
    </div>
  )
}

function InputField({
  label,
  required = false,
  ...props
}: {
  label: string
  required?: boolean
  placeholder?: string
  value: string
  onChange: (e: React.ChangeEvent<HTMLInputElement>) => void
}) {
  return (
    <label className="block space-y-1">
      <span className="text-xs font-medium text-foreground">
        {label}
        {required && <span className="text-red-500 ml-0.5">*</span>}
      </span>
      <input
        className="w-full bg-input border border-input-border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-primary"
        {...props}
      />
    </label>
  )
}
