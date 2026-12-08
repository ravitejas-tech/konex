import React from 'react'
import { Link } from 'react-router-dom'
import { FileText, ExternalLink, Clock, Eye } from 'lucide-react'
import type { DealProposalSummary } from '../types/pipeline'
import { proposalFile, openSavedAttachment } from '../lib/proposalDetails'
import { proposalTiming } from '../lib/pipelineStats'
import { formatDate } from '../utils/date'

const TONE = { ok: 'text-muted-foreground', soon: 'text-amber-400', overdue: 'text-rose-400' } as const

/** The deal's proposal at a glance: number, PDF, status and response window. */
const DealProposalCard: React.FC<{ proposal: DealProposalSummary }> = ({ proposal }) => {
  const file = proposalFile(proposal)
  const manual = proposal.proposal_type === 'manually_added'
  const timing = proposalTiming(proposal.sent_at, new Date(), proposal.status)

  return (
    <div className="surface rounded-xl border border-border p-5 shadow-sm space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-foreground flex items-center gap-1.5">
          <FileText size={14} className="text-amber-400" /> Proposal
        </h3>
        <Link
          to={`/proposals/${proposal.id}`}
          className="flex items-center gap-1 text-[11px] font-semibold text-primary hover:underline"
        >
          Open <ExternalLink size={11} />
        </Link>
      </div>

      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="text-lg font-bold text-foreground leading-tight">{proposal.proposal_number || '—'}</div>
          <div className="text-[11px] text-muted-foreground truncate">
            {manual ? 'Sent outside Konex' : `v${proposal.current_version} · ${proposal.status_label}`}
            {proposal.sent_at && ` · sent ${formatDate(proposal.sent_at, { month: 'short', day: 'numeric', year: 'numeric', ...(manual ? { timeZone: 'UTC' } : {}) })}`}
          </div>
        </div>
        {file && (
          <button
            type="button"
            onClick={() => openSavedAttachment(proposal.id, file)}
            className="flex shrink-0 items-center gap-1 rounded-full border border-amber-500/30 bg-amber-500/10 px-2.5 py-1 text-[11px] font-bold text-amber-400 hover:bg-amber-500/20 active:scale-95 transition-all"
          >
            <Eye size={12} /> View PDF
          </button>
        )}
      </div>

      {timing && (
        <div className={`flex items-center gap-1.5 text-xs font-semibold ${TONE[timing.tone]}`} title="Clients have 30 days to respond to a proposal">
          <Clock size={12} /> {timing.label}
        </div>
      )}
    </div>
  )
}

export default DealProposalCard
