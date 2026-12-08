import { Eye, Layers } from 'lucide-react'
import type { ProposalVersion } from '../types'
import { formatDateTime } from '../utils/date'

const fmt = (d?: string) =>
  d ? formatDateTime(d, { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—'

interface ProposalVersionsListProps {
  versions: ProposalVersion[]
  isLoading: boolean
  onViewEmail: (v: ProposalVersion) => void
}

/** Every version sent for this proposal (newest first): what changed, who
 *  approved and sent it, and the email the client received. */
export default function ProposalVersionsList({ versions, isLoading, onViewEmail }: ProposalVersionsListProps) {
  if (isLoading) return <p className="text-sm text-muted-foreground py-10 text-center">Loading versions…</p>
  if (versions.length === 0) {
    return (
      <div className="py-10 text-center">
        <Layers size={28} className="mx-auto text-muted-foreground/40 mb-2" />
        <p className="text-sm text-muted-foreground">No version has been sent to the client yet.</p>
      </div>
    )
  }

  return (
    <ol className="space-y-3">
      {versions.map((v) => (
        <li key={v.version_number} className="rounded-xl border border-border p-4 bg-card">
          <div className="flex items-start justify-between gap-3 flex-wrap">
            <div className="flex items-center gap-2">
              <span className="text-xs font-extrabold px-2 py-0.5 rounded-md chip-primary">v{v.version_number}</span>
              <span className="text-sm font-semibold">
                {v.version_number === 1 ? 'Original proposal' : 'Revised proposal'}
              </span>
              {!v.sent_at && (
                <span className="text-[10px] font-bold uppercase tracking-wide px-1.5 py-0.5 rounded bg-muted text-muted-foreground">Draft</span>
              )}
            </div>
            <span className="text-[11px] text-muted-foreground">{v.sent_at ? `Sent ${fmt(v.sent_at)}` : `Started ${fmt(v.created)}`}</span>
          </div>

          {v.change_note && <p className="text-sm mt-2">{v.change_note}</p>}

          {v.sent_at && (
            <div className="flex items-center justify-between gap-3 flex-wrap mt-3 pt-3 border-t border-border">
              <p className="text-[11px] text-muted-foreground">
                Sent by {v.sent_by_name || '—'}
                {v.approver_name ? ` · approved by ${v.approver_name}` : ''}
              </p>
              <button onClick={() => onViewEmail(v)} className="flex items-center gap-1 text-[11px] text-primary hover:underline font-medium">
                <Eye size={11} /> View email
              </button>
            </div>
          )}
        </li>
      ))}
    </ol>
  )
}
