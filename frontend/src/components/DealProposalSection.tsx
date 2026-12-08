import React, { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Link } from 'react-router-dom'
import { FileText, Upload, X, Eye, Pencil, ExternalLink, Lock, Loader2, AlertTriangle, RefreshCw } from 'lucide-react'
import toast from 'react-hot-toast'
import LiveProposalPDFEditor from './LiveProposalPDFEditor'
import type { Proposal } from '../types'
import type { ThobProposalData } from '../types/thob_proposal'
import {
  type DealProposalDraft,
  commercialTotal,
  editorInitialData,
  sowFileName,
  extractProposalPdf,
  applyExtractedPdf,
  pdfClientMismatch,
  checkProposalNumber,
  fetchSavedPdf,
  type ExtractedProposalPdf,
  type ProposalNumberCheck,
} from '../lib/dealProposal'
import { proposalPdfPath, openProposalPdf } from '../lib/proposalDetails'

interface DealProposalSectionProps {
  deal: { title?: string; company?: string; contact_name?: string }
  draft: DealProposalDraft
  onChange: React.Dispatch<React.SetStateAction<DealProposalDraft>>
  /** The proposal already saved for this deal (Edit Deal); absent while adding one */
  savedProposal?: Proposal | null
  /** Sent through Scoutr: shown as sent, changed only by a revision on the proposal page */
  readOnly?: boolean
  /** Leave out the divider and heading — the parent form already shows them */
  bare?: boolean
  /** Called with what was read from an uploaded SOW, so the deal's empty fields can be filled */
  onPdfRead?: (extracted: ExtractedProposalPdf) => void
  /** Shown under the heading (e.g. the matching-lead hint) */
  children?: React.ReactNode
}

const inputClass =
  'w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-1 focus:ring-primary disabled:opacity-60 disabled:cursor-not-allowed'

const money = (symbol: string | undefined, n: number | undefined) =>
  `${symbol || '₹'} ${new Intl.NumberFormat('en-IN').format(Number(n) || 0)}`

/** Proposal number, sent date, commercial details and SOW PDF of a Proposal Sent deal. */
const DealProposalSection: React.FC<DealProposalSectionProps> = ({
  deal,
  draft,
  onChange,
  savedProposal,
  readOnly = false,
  bare = false,
  onPdfRead,
  children,
}) => {
  const [editorOpen, setEditorOpen] = useState(false)
  const [readingPdf, setReadingPdf] = useState(false)
  // The file whose contents may still be applied — a removed or replaced file's result is dropped
  const pendingFile = useRef<File | null>(null)
  // Client named in the uploaded PDF, to flag a PDF prepared for someone else
  const [pdfClient, setPdfClient] = useState<string | undefined>()
  const clientMismatch = !!pdfClient && pdfClientMismatch(pdfClient, deal.contact_name)

  // Warn as soon as a typed / read number belongs to another proposal (saving re-checks it)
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
  const commercials = draft.pdfData?.commercial_and_timeline
  const savedSow = sowFileName(savedProposal)
  const scoutrPdfPath = readOnly && savedProposal ? proposalPdfPath(savedProposal) : null

  const setSowFile = (file: File | null) => {
    pendingFile.current = file
    if (!file) setPdfClient(undefined)
    onChange(d => ({ ...d, sowFile: file }))
  }

  /** The SOW is the proposal the client already received: read its number, date and commercials. */
  const handleSow = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] ?? null
    e.target.value = ''
    setSowFile(file)
    setPdfClient(undefined)
    if (file) await readPdf(file, true)
  }

  /** Fill the form from the SOW already saved with the proposal — nothing is uploaded again. */
  const rereadSavedPdf = async () => {
    if (!savedProposal || !savedSow) return
    setReadingPdf(true)
    let file: File
    try {
      file = await fetchSavedPdf(savedProposal.id, savedSow)
    } catch {
      setReadingPdf(false)
      toast.error('The saved PDF could not be loaded')
      return
    }
    pendingFile.current = file
    setPdfClient(undefined)
    await readPdf(file, false)
  }

  /** `isUpload`: a newly chosen file — dropped if unreadable; a saved one is left as it is. */
  const readPdf = async (file: File, isUpload: boolean) => {
    setReadingPdf(true)
    try {
      const extracted = await extractProposalPdf(file)
      if (pendingFile.current !== file) return
      onChange(d => applyExtractedPdf(d, extracted, deal))
      setPdfClient(extracted.contact_name)
      onPdfRead?.(extracted)
      if (extracted.found.length) {
        toast.success(
          `Filled from the PDF: ${extracted.found.join(', ')}. Review them in Edit Commercials${isUpload ? '' : ', then Save'}.`,
          { duration: 7000 },
        )
      } else {
        toast('No commercial details found in this PDF — check that it is the SOW sent to the client.', { duration: 6000 })
      }
    } catch (err: any) {
      if (pendingFile.current !== file) return
      // A new file that isn't a readable PDF would be rejected on save too, so drop it now
      if (isUpload) setSowFile(null)
      toast.error(err?.response?.data?.detail || 'Could not read the PDF')
    } finally {
      if (pendingFile.current === file || pendingFile.current === null) setReadingPdf(false)
      if (!isUpload && pendingFile.current === file) pendingFile.current = null
    }
  }

  const handleCommercialsSaved = (data: ThobProposalData) => {
    // The editor's cover page has its own number field — the last one edited wins
    onChange(d => ({ ...d, pdfData: data, proposalNumber: data.proposal_number?.trim() || d.proposalNumber }))
  }

  return (
    <div className={bare ? 'space-y-4' : 'space-y-4 pt-4 border-t border-slate-100 dark:border-border'}>
      {!bare && <div className="flex items-center justify-between gap-3">
        <h3 className="text-sm font-semibold text-foreground uppercase tracking-wider">Proposal & Commercial Details</h3>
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
              ? 'Sent to the client through Scoutr. To change it, open the proposal and start a revision.'
              : 'Created in Scoutr and not sent yet. Edit it on the proposal page.'}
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
            placeholder="THB/023"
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

      {/* Commercial details — the same figures printed in the proposal PDF */}
      <div className="rounded-md border border-border bg-muted/20 p-3 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-foreground">Commercial Details</span>
          {/* Commercials come from the SOW PDF — editable only once read, never typed from scratch */}
          {(readOnly || commercials) && (
            <button
              type="button"
              onClick={() => setEditorOpen(true)}
              className="flex items-center gap-1.5 rounded-md border border-border px-2.5 py-1 text-[11px] font-semibold text-foreground hover:bg-muted transition-colors"
            >
              {readOnly ? <Eye size={12} /> : <Pencil size={12} />}
              {readOnly ? 'View Commercials' : 'Edit Commercials'}
            </button>
          )}
        </div>
        {commercials ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1.5 text-xs">
            <div className="flex justify-between gap-2">
              <span className="text-muted-foreground">One-time ({commercials.one_time_pricing?.items?.length || 0} items)</span>
              <span className="text-foreground font-medium">{money(commercials.currency_symbol, commercials.one_time_pricing?.total_payable)}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-muted-foreground">Subscription ({commercials.monthly_pricing?.items?.length || 0} items)</span>
              <span className="text-foreground font-medium">{money(commercials.currency_symbol, commercials.monthly_pricing?.total_payable)}</span>
            </div>
            {commercials.project_duration && (
              <div className="flex justify-between gap-2">
                <span className="text-muted-foreground">Project duration</span>
                <span className="text-foreground">{commercials.project_duration}</span>
              </div>
            )}
            <div className="flex justify-between gap-2">
              <span className="text-muted-foreground">Total payable</span>
              <span className="text-emerald-400 font-bold">{money(commercials.currency_symbol, commercialTotal(commercials))}</span>
            </div>
          </div>
        ) : (
          <p className="text-[11px] text-muted-foreground">
            {readOnly
              ? 'No commercial details on this proposal.'
              : readingPdf
                ? 'Reading commercial details from the PDF…'
                : 'No commercial details yet — upload the SOW PDF and they will be read from it.'}
          </p>
        )}
      </div>

      {/* SOW PDF */}
      <div>
        <label className="block text-xs font-medium text-muted-foreground mb-1">SOW PDF</label>
        <div className="flex flex-wrap items-center gap-2">
          {savedSow && !draft.sowFile && (
            <button
              type="button"
              onClick={() => openProposalPdf(`/proposals/${savedProposal!.id}/saved-attachments/${encodeURIComponent(savedSow)}`, true)}
              className="flex items-center gap-1.5 rounded-md border border-border bg-background px-2.5 py-1.5 text-xs text-foreground hover:bg-muted max-w-full"
              title="View / download"
            >
              <FileText size={13} className="text-amber-400 shrink-0" />
              <span className="truncate">{savedSow}</span>
            </button>
          )}
          {scoutrPdfPath && (
            <button
              type="button"
              onClick={() => openProposalPdf(scoutrPdfPath, true)}
              className="flex items-center gap-1.5 rounded-md border border-border bg-background px-2.5 py-1.5 text-xs text-foreground hover:bg-muted"
            >
              <FileText size={13} className="text-amber-400 shrink-0" />
              <span>Sent proposal PDF{savedProposal && savedProposal.version_count > 1 ? ` (v${savedProposal.version_count})` : ''}</span>
            </button>
          )}
          {draft.sowFile && (
            <span className="flex items-center gap-1.5 rounded-md border border-primary/40 bg-primary/10 px-2.5 py-1.5 text-xs text-foreground max-w-full">
              <FileText size={13} className="text-primary shrink-0" />
              <span className="truncate">{draft.sowFile.name}</span>
              <button type="button" onClick={() => setSowFile(null)} className="text-muted-foreground hover:text-foreground" title="Remove">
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
          {!readOnly && savedSow && !draft.sowFile && !readingPdf && (
            <button
              type="button"
              onClick={rereadSavedPdf}
              className="flex items-center gap-1.5 rounded-md border border-border px-2.5 py-1.5 text-xs font-semibold text-muted-foreground hover:text-primary hover:border-primary/50 transition-colors"
              title="Fill number, date, commercials, scope and billing from the saved PDF"
            >
              <RefreshCw size={13} /> Re-read PDF
            </button>
          )}
          {readingPdf && (
            <span className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
              <Loader2 size={12} className="animate-spin" /> Reading commercials from the PDF…
            </span>
          )}
          {clientMismatch && (
            <span className="basis-full flex items-start gap-1.5 rounded-md border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-300">
              <AlertTriangle size={12} className="mt-0.5 shrink-0" />
              <span>This PDF was prepared for <strong className="font-semibold">{pdfClient}</strong>, but the deal's contact is{' '}
              <strong className="font-semibold">{deal.contact_name}</strong>. Check that it is the right PDF.</span>
            </span>
          )}
          {readOnly && !savedSow && !scoutrPdfPath && (
            <span className="text-[11px] text-muted-foreground">No PDF attached.</span>
          )}
        </div>
      </div>

      {/* Mounted only while open so each deal starts from its own data; portalled because
          the Edit Deal panel is transformed, which would trap a fixed-position modal. */}
      {editorOpen && createPortal(
        <LiveProposalPDFEditor
          nativeProposalRoutes
          isOpen
          onClose={() => setEditorOpen(false)}
          initialSection="pricing"
          initialData={editorInitialData(deal, draft)}
          proposalId={readOnly ? savedProposal?.id : undefined}
          readOnly={readOnly}
          numberLocked={readOnly}
          onSave={handleCommercialsSaved}
        />,
        document.body,
      )}
    </div>
  )
}

/** Deal Amount when it comes from the commercials: the total payable, not typed in. */
export const CommercialAmountField: React.FC<{ total: number }> = ({ total }) => (
  <div>
    <div className="flex">
      <div className="bg-muted border border-border rounded-l-md px-3 py-2 text-sm text-muted-foreground flex items-center justify-center w-20">
        INR (₹)
      </div>
      <div className="flex-1 rounded-r-md border border-l-0 border-border bg-muted/30 px-3 py-2 text-sm font-semibold text-emerald-400">
        {new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 }).format(total)}
      </div>
    </div>
    <p className="mt-1 text-[10px] text-muted-foreground">Total payable from the commercial details</p>
  </div>
)

export default DealProposalSection
