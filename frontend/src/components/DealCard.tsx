import React from 'react'
import {
  Mail, Phone, Edit, Flame, Sun, Tag, FileText, Clock, Copy, User as UserIcon, MapPin,
  CheckCircle2, CalendarClock, Trophy, XCircle, Layers,
} from 'lucide-react'
import type { PipelineItem } from '../types/pipeline'
import { formatDateTime, formatDate } from '../utils/date'
import { proposalPdfPath, openProposalPdf } from '../lib/proposalDetails'
import { sowFileName } from '../lib/dealProposal'
import { proposalTiming, shortINR } from '../lib/pipelineStats'
import SourcePill from './SourcePill'
import { dealPhase, initials, closeDateInfo, distinctCategory, dealAddress, moneyTone, MONEY_TEXT, MONEY_TINT } from '../lib/dealCard'

const formatCurrency = (amount: number, currency: string) =>
  new Intl.NumberFormat('en-IN', { style: 'currency', currency: currency || 'INR' }).format(amount)

const TONE = { ok: 'text-muted-foreground', soon: 'text-amber-400', overdue: 'text-rose-400' } as const

interface DealCardProps {
  deal: PipelineItem
  onEdit: (e: React.MouseEvent) => void
  onCopy: (text: string, what: string) => void
}

/** Board card: the opportunity in early stages, the proposal in Proposal Sent / Negotiation,
 *  the outcome once closed. Every line stays inside the card (long text is shortened). */
const DealCard: React.FC<DealCardProps> = ({ deal, onEdit, onCopy }) => {
  const phase = dealPhase(deal.stage)
  const proposal = deal.proposal
  const pdfPath = proposal ? proposalPdfPath(proposal) : null
  const hasSow = !!proposal && proposal.proposal_type === 'manually_added' && !!sowFileName(proposal)
  const timing = phase === 'proposal' && proposal ? proposalTiming(proposal.sent_at, new Date(), proposal.status) : null
  const close = phase === 'early' ? closeDateInfo(deal.expected_close_date) : null
  const category = distinctCategory(deal)
  const address = dealAddress(deal)
  const nextDue = deal.next_task_due ? new Date(deal.next_task_due) : null
  const nextOverdue = !!nextDue && nextDue.getTime() < Date.now()
  const tone = moneyTone(deal.stage)
  // No amount entered yet: say nothing rather than ₹0.00
  const hasAmount = (Number(deal.amount) || 0) > 0
  const breakdown = phase === 'proposal' && proposal
    ? [
        (proposal.one_time_total || 0) > 0 ? `One-time ${shortINR(proposal.one_time_total!)}` : null,
        (proposal.subscription_total || 0) > 0 ? `Subscription ${shortINR(proposal.subscription_total!)}` : null,
      ].filter(Boolean).join(' · ')
    : ''
  const showValueBox = hasAmount || !!proposal || !!timing || !!close
    || (phase === 'won' && !!deal.closed_at) || (phase === 'lost' && !!deal.loss_reason)

  return (
    <div className="min-w-0 space-y-2.5">
      {/* Title, company · industry, quick actions */}
      <div className="flex justify-between items-start gap-2">
        <div className="min-w-0">
          <h4 className="text-[15px] font-semibold text-[#5ba5d1] leading-tight line-clamp-2 break-words" title={deal.title}>
            {deal.title}
          </h4>
          {deal.source && <SourcePill source={deal.source} className="mt-1" />}
          {(deal.company || deal.industry) && (
            <div className="mt-0.5 text-[11px] truncate" title={[deal.company, deal.industry].filter(Boolean).join(' · ')}>
              {deal.company && <span className="text-primary font-medium">{deal.company}</span>}
              {deal.company && deal.industry && <span className="text-muted-foreground"> · </span>}
              {deal.industry && <span className="text-muted-foreground">{deal.industry}</span>}
            </div>
          )}
          {(deal.updated || deal.created) && (
            <div className="mt-0.5 text-[10px] text-muted-foreground/80 font-medium" title={deal.updated ? 'Last updated' : 'Created'}>
              {formatDateTime(deal.updated || deal.created, {
                month: '2-digit', day: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true,
              })}
            </div>
          )}
        </div>
        <div className="flex items-center gap-0.5 shrink-0">
          <button onClick={(e) => { e.stopPropagation(); onEdit(e) }} className="text-muted-foreground hover:text-foreground opacity-70 hover:opacity-100 transition-opacity p-1 rounded hover:bg-muted" title="Edit Deal">
            <Edit size={14} />
          </button>
        </div>
      </div>

      {/* Tags, category, priority */}
      {(deal.tags || category || deal.priority === 'high') && (
        <div className="flex flex-wrap gap-1">
          {(deal.tags || '').split(',').map((t) => t.trim()).filter(Boolean).map((tag, idx) => {
            const lower = tag.toLowerCase()
            const isHot = lower.includes('hot')
            const isWarm = lower.includes('warm')
            return (
              <span key={idx} className={`inline-flex max-w-full items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                isHot ? 'bg-red-500/15 text-red-400 border-red-500/30'
                  : isWarm ? 'bg-amber-500/15 text-amber-400 border-amber-500/30'
                  : 'bg-blue-500/15 text-blue-400 border-blue-500/30'
              }`}>
                {isHot ? <Flame size={10} className="shrink-0" /> : isWarm ? <Sun size={10} className="shrink-0" /> : <Tag size={10} className="shrink-0" />}
                <span className="truncate">{tag}</span>
              </span>
            )
          })}
          {category && (
            <span className="inline-flex max-w-full items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full border border-border bg-muted/40 text-muted-foreground" title="Category">
              <Layers size={10} className="shrink-0" /><span className="truncate">{category}</span>
            </span>
          )}
          {deal.priority === 'high' && (
            <span className="inline-flex items-center text-[10px] font-bold px-2 py-0.5 rounded-full border border-rose-500/30 bg-rose-500/10 text-rose-400">
              High priority
            </span>
          )}
        </div>
      )}

      {/* Value block — what matters at this stage; left out when there is nothing to show */}
      {showValueBox && (
      <div className={`rounded-md px-2.5 py-2 space-y-1 ${MONEY_TINT[tone]}`}>
        {(hasAmount || proposal) && (
        <div className="flex items-center justify-between gap-2 min-w-0">
          {hasAmount && (
            <div className="min-w-0">
              <div className="text-[9px] uppercase tracking-wider font-semibold text-muted-foreground">
                {phase === 'early' ? 'Expected value' : phase === 'proposal' ? 'Total payable' : phase === 'won' ? 'Won value' : 'Lost value'}
              </div>
              <div className={`text-base font-bold leading-tight truncate ${MONEY_TEXT[tone]}`}>{formatCurrency(Number(deal.amount), deal.currency)}</div>
            </div>
          )}
          {proposal && (
            <button
              type="button"
              disabled={!pdfPath}
              onClick={(e) => { e.stopPropagation(); if (pdfPath) openProposalPdf(pdfPath) }}
              title={pdfPath ? (hasSow ? 'View SOW PDF' : 'View proposal PDF') : 'No PDF attached'}
              className="shrink-0 inline-flex max-w-[55%] items-center gap-1 rounded-full border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[10px] font-bold text-amber-400 hover:bg-amber-500/20 disabled:cursor-default disabled:hover:bg-amber-500/10 transition-colors"
            >
              <FileText size={10} className="shrink-0" />
              <span className="truncate">{proposal.proposal_number || 'Proposal'}{pdfPath ? (hasSow ? ' · SOW' : ' · PDF') : ''}</span>
            </button>
          )}
        </div>
        )}

        {breakdown && <div className="text-[10px] text-muted-foreground truncate">{breakdown}</div>}
        {timing && (
          <div className={`flex items-center gap-1 text-[10px] font-semibold ${TONE[timing.tone]}`} title="Clients have 30 days to respond to a proposal">
            <Clock size={10} className="shrink-0" /> <span className="truncate">{timing.label}</span>
          </div>
        )}
        {phase === 'proposal' && proposal && (
          <div className="text-[10px] text-muted-foreground truncate">
            {proposal.proposal_type === 'manually_added'
              ? 'Sent outside Scoutr'
              : `v${proposal.current_version} · ${proposal.status_label}`}
          </div>
        )}
        {close && (
          <div className={`flex items-center gap-1 text-[10px] font-semibold ${TONE[close.tone]}`}>
            <CalendarClock size={10} className="shrink-0" /> <span className="truncate">{close.label}</span>
          </div>
        )}
        {phase === 'won' && deal.closed_at && (
          <div className="flex items-center gap-1 text-[10px] font-semibold text-emerald-400">
            <Trophy size={10} className="shrink-0" /> Won on {formatDate(deal.closed_at)}
          </div>
        )}
        {phase === 'lost' && deal.loss_reason && (
          <div className="flex items-start gap-1 text-[10px] font-medium text-rose-400" title={deal.loss_reason}>
            <XCircle size={10} className="shrink-0 mt-px" /> <span className="line-clamp-2 break-words">{deal.loss_reason}</span>
          </div>
        )}
      </div>
      )}

      {/* People and place */}
      <div className="space-y-1 text-[11px] text-muted-foreground">
        {deal.contact_name && (
          <div className="flex items-center gap-1.5 min-w-0" title="Contact">
            <UserIcon size={11} className="shrink-0" /> <span className="truncate text-foreground">{deal.contact_name}</span>
          </div>
        )}
        {deal.contact_email && (
          <button
            type="button"
            onClick={(e) => { e.stopPropagation(); onCopy(deal.contact_email!, 'Email') }}
            className="group/copy flex w-full items-center gap-1.5 min-w-0 text-left hover:text-foreground transition-colors"
            title="Click to copy"
          >
            <Mail size={11} className="shrink-0" />
            <span className="truncate">{deal.contact_email}</span>
            <Copy size={10} className="shrink-0 opacity-0 group-hover/copy:opacity-100 transition-opacity" />
          </button>
        )}
        {deal.contact_phone && (
          <div className="flex items-center gap-1.5 min-w-0">
            <Phone size={11} className="shrink-0" /> <span className="truncate">{deal.contact_phone}</span>
          </div>
        )}
        {address && (
          <div className="flex items-center gap-1.5 min-w-0" title={address}>
            <MapPin size={11} className="shrink-0" /> <span className="truncate">{address}</span>
          </div>
        )}
        {deal.owner && (
          <div className="flex items-center gap-1.5 min-w-0" title="Owner">
            <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-primary/20 text-[8px] font-bold text-primary">
              {initials(deal.owner)}
            </span>
            <span className="truncate">{deal.owner}</span>
          </div>
        )}
      </div>

      {deal.next_task_title && phase !== 'won' && phase !== 'lost' && (
        <div className={`flex items-center gap-1.5 text-[11px] min-w-0 ${nextOverdue ? 'text-rose-400' : 'text-foreground'}`} title="Next task">
          <CheckCircle2 size={11} className="shrink-0" />
          <span className="truncate">
            Next: {deal.next_task_title}
            {nextDue && <span className="text-muted-foreground"> · {formatDate(deal.next_task_due!, { month: 'short', day: 'numeric' })}</span>}
          </span>
        </div>
      )}

    </div>
  )
}

export default DealCard
