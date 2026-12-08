import React, { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { FileText, Upload, X, ExternalLink, Lock } from 'lucide-react'
import type { Proposal } from '../types'
import {
  type DealProposalDraft,
  sowFileName,
  checkProposalNumber,
  type ProposalNumberCheck,
} from '../lib/dealProposal'
import { openSavedAttachment } from '../lib/proposalDetails'

interface DealProposalSectionProps {
  draft: DealProposalDraft
  onChange: React.Dispatch<React.SetStateAction<DealProposalDraft>>
  /** The proposal already saved for this deal (Edit Deal); absent while adding one */
  savedProposal?: Proposal | null
  /** Sent through Konex: shown as sent, changed only by a revision on the proposal page */
  readOnly?: boolean
  /** Leave out the divider and heading — the parent form already shows them */
  bare?: boolean
  /** Shown under the heading (e.g. the matching-lead hint) */
  children?: React.ReactNode
}

const inputClass =
  'w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-1 focus:ring-primary disabled:opacity-60 disabled:cursor-not-allowed'

/** Proposal number, sent date and SOW PDF of a Proposal Sent deal. */
const DealProposalSection: React.FC<DealProposalSectionProps> = ({
  draft,
  onChange,
  savedProposal,
  readOnly = false,
  bare = false,
  children,
}) => {
  // Warn as soon as a typed number belongs to another proposal (saving re-checks it)
  const [numberTaken, setNumberTaken] = useState<ProposalNumberCheck | null>(null)
  const typedNumber = draft.proposalNumber.trim()
  useEffect(() => {
    setNumberTaken(null)
    if (readOnly || !typedNumber || typedNumber === savedProposal?.proposal_number) return
    let active = true
    const t = setTimeout(() => {
      checkProposalNumber(typedNumber, savedProposal?.id)
        .then((res) => { if (active && res.valid && !res.available) setNumberTaken(res) })
        .catch(() => { /* no access to proposals — the save reports it */ })
    }, 400)
    return () => { active = false; clearTimeout(t) }
  }, [typedNumber, readOnly, savedProposal?.id, savedProposal?.proposal_number])
  const savedSow = sowFileName(savedProposal)

  const handleSow = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] ?? null
    e.target.value = ''
    onChange(d => ({ ...d, sowFile: file }))
  }

  return (
    <div className={bare ? 'space-y-4' : 'space-y-4 pt-4 border-t border-slate-100 dark:border-border'}>
      {!bare && <div className="flex items-center justify-between gap-3">
        <h3 className="text-sm font-semibold text-foreground uppercase tracking-wider">Proposal Details</h3>
        {savedProposal && (
          <Link
            to={`/proposals/${savedProposal.id}`}
            className="flex items-center gap-1 text-[11px] font-semibold text-primary hover:underline shrink-0"
          >
            Open proposal <ExternalLink size={11} />
          </Link>
        )}
      </div>}

      {children}

      {readOnly && (
        <div className="flex items-start gap-2 rounded-md border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-300">
          <Lock size={12} className="mt-0.5 shrink-0" />
          <span>
            {savedProposal?.sent_at
              ? 'Sent to the client through Konex. To change it, open the proposal and start a revision.'
              : 'Created in Konex and not sent yet. Edit it on the proposal page.'}
          </span>
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <label className="block text-xs font-medium text-muted-foreground mb-1">Proposal Number</label>
          <input
            type="text"
            value={draft.proposalNumber}
            onChange={(e) => onChange({ ...draft, proposalNumber: e.target.value })}
            placeholder="PROP/023"
            disabled={readOnly}
            className={inputClass}
          />
          {numberTaken?.holder && (
            <div className="mt-1.5 rounded-md border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-300 space-y-1">
              <div>
                <strong className="font-semibold">{numberTaken.proposal_number}</strong> is already used by{' '}
                <strong className="font-semibold">{numberTaken.holder.company}</strong>
                {numberTaken.holder.deal_title ? <> (deal “{numberTaken.holder.deal_title}”)</> : null}.
              </div>
              <div className="flex flex-wrap gap-3 font-semibold">
                <Link to={`/proposals/${numberTaken.holder.id}`} target="_blank" className="hover:underline">Open it</Link>
                {numberTaken.next_number && (
                  <button type="button" onClick={() => onChange(d => ({ ...d, proposalNumber: numberTaken.next_number! }))} className="hover:underline">
                    Use {numberTaken.next_number} instead
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
        <div>
          <label className="block text-xs font-medium text-muted-foreground mb-1">Sent Date</label>
          <input
            type="date"
            onClick={(e) => { try { (e.target as HTMLInputElement).showPicker() } catch { /* unsupported */ } }}
            value={draft.sentDate}
            onChange={(e) => onChange({ ...draft, sentDate: e.target.value })}
            disabled={readOnly}
            className={inputClass}
          />
        </div>
      </div>

      {/* SOW PDF */}
      <div>
        <label className="block text-xs font-medium text-muted-foreground mb-1">SOW PDF</label>
        <div className="flex flex-wrap items-center gap-2">
          {savedSow && !draft.sowFile && (
            <button
              type="button"
              onClick={() => openSavedAttachment(savedProposal!.id, savedSow)}
              className="flex items-center gap-1.5 rounded-md border border-border bg-background px-2.5 py-1.5 text-xs text-foreground hover:bg-muted max-w-full"
              title="View / download"
            >
              <FileText size={13} className="text-amber-400 shrink-0" />
              <span className="truncate">{savedSow}</span>
            </button>
          )}
          {draft.sowFile && (
            <span className="flex items-center gap-1.5 rounded-md border border-primary/40 bg-primary/10 px-2.5 py-1.5 text-xs text-foreground max-w-full">
              <FileText size={13} className="text-primary shrink-0" />
              <span className="truncate">{draft.sowFile.name}</span>
              <button type="button" onClick={() => onChange(d => ({ ...d, sowFile: null }))} className="text-muted-foreground hover:text-foreground" title="Remove">
                <X size={12} />
              </button>
            </span>
          )}
          {!readOnly && (
            <label className="flex items-center gap-1.5 rounded-md border border-dashed border-border px-2.5 py-1.5 text-xs font-semibold text-muted-foreground hover:text-primary hover:border-primary/50 cursor-pointer transition-colors">
              <Upload size={13} />
              {savedSow || draft.sowFile ? 'Replace PDF' : 'Upload PDF'}
              <input type="file" accept="application/pdf,.pdf" onChange={handleSow} className="hidden" />
            </label>
          )}
          {readOnly && !savedSow && (
            <span className="text-[11px] text-muted-foreground">No PDF attached.</span>
          )}
        </div>
      </div>
    </div>
  )
}

export default DealProposalSection
