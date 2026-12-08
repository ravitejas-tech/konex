import React from 'react'
import { Link } from 'react-router-dom'
import { FileText, ExternalLink, Clock, Eye } from 'lucide-react'
import type { DealProposalSummary } from '../types/pipeline'
import { proposalPdfPath, openProposalPdf } from '../lib/proposalDetails'
import { proposalTiming, shortINR } from '../lib/pipelineStats'
import { formatDate } from '../utils/date'

const TONE = { ok: 'text-muted-foreground', soon: 'text-amber-400', overdue: 'text-rose-400' } as const

/** The deal's proposal at a glance: number, PDF, status, response window and pricing split. */
const DealProposalCard: React.FC<{ proposal: DealProposalSummary }> = ({ proposal }) => {
  const pdfPath = proposalPdfPath(proposal)
  const manual = proposal.proposal_type === 'manually_added'
  const timing = proposalTiming(proposal.sent_at, new Date(), proposal.status)
  const oneTime = proposal.one_time_total || 0
  const subscription = proposal.subscription_total || 0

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
            {manual ? 'Sent outside Scoutr' : `v${proposal.current_version} · ${proposal.status_label}`}
            {proposal.sent_at && ` · sent ${formatDate(proposal.sent_at, { month: 'short', day: 'numeric', year: 'numeric', ...(manual ? { timeZone: 'UTC' } : {}) })}`}
          </div>
        </div>
        {pdfPath && (
          <button
            type="button"
            onClick={() => openProposalPdf(pdfPath)}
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

      {(oneTime > 0 || subscription > 0) && (
        <div className="grid grid-cols-2 gap-2 pt-3 border-t border-border">
          {oneTime > 0 && (
            <div className="rounded-lg bg-muted/30 px-2.5 py-2">
              <div className="text-[9px] uppercase tracking-wider font-semibold text-muted-foreground">One-time</div>
              <div className="text-sm font-bold text-foreground">{shortINR(oneTime)}</div>
            </div>
          )}
          {subscription > 0 && (
            <div className="rounded-lg bg-muted/30 px-2.5 py-2">
              <div className="text-[9px] uppercase tracking-wider font-semibold text-muted-foreground">Subscription</div>
              <div className="text-sm font-bold text-foreground">{shortINR(subscription)}</div>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

export default DealProposalCard
