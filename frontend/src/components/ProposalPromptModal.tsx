import { useEffect, useState } from 'react'
import { X, ArrowRight, FileSignature, Building2 } from 'lucide-react'
import toast from 'react-hot-toast'
import { listRecords } from '../api/records'
import type { PipelineItem, PipelineStage } from '../types/pipeline'
import { PROPOSAL_REQUEST_STAGE } from '../lib/dealProposal'
import { DEFAULT_SOW_TEMPLATE_ID } from '../lib/sowTemplates'
import SowTemplatePicker from './SowTemplatePicker'

export interface ProposalPromptParams {
  dealId: string
  leadId?: string
  title: string
  subject: string
  leadName: string
  leadEmail: string
  amount?: number
  templateId?: string
  sowTemplateId?: string
}

interface Props {
  deal: PipelineItem
  sourceStageSlug?: string
  stages: PipelineStage[]
  onClose: () => void
  onProceed: (params: ProposalPromptParams) => void
}

const inr = (amount: number) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(amount)

function Step({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <section>
      <div className="flex items-center gap-2.5 mb-3">
        <span className="h-5 w-5 rounded-full bg-primary/15 text-primary text-[11px] font-bold flex items-center justify-center">{n}</span>
        <h3 className="text-sm font-semibold">{title}</h3>
      </div>
      <div className="space-y-3 pl-[1.875rem]">{children}</div>
    </section>
  )
}

function Label({ children }: { children: React.ReactNode }) {
  return <span className="block text-[11px] font-semibold uppercase tracking-wider text-muted-foreground mb-1.5">{children}</span>
}

export default function ProposalPromptModal({ deal, sourceStageSlug, stages, onClose, onProceed }: Props) {
  const defaultSubject = `Proposal: ${deal.title}`
  const [subject, setSubject] = useState(defaultSubject)
  const [leadName, setLeadName] = useState(deal.contact_name || '')
  const [leadEmail, setLeadEmail] = useState(deal.contact_email || '')
  const [templateId, setTemplateId] = useState('')
  const [sowTemplateId, setSowTemplateId] = useState(DEFAULT_SOW_TEMPLATE_ID)
  const [templates, setTemplates] = useState<{ id: string; name: string; subject: string }[]>([])

  useEffect(() => {
    listRecords<{ id: string; name: string; subject: string }>('email_templates')
      .then(setTemplates)
      .catch(() => toast.error('Could not load proposal email templates'))
  }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const sourceName = stages.find((s) => s.slug === sourceStageSlug)?.name
  const targetName = stages.find((s) => s.slug === PROPOSAL_REQUEST_STAGE)?.name || 'Proposal Request'

  const pickTemplate = (id: string) => {
    setTemplateId(id)
    const tmpl = templates.find((t) => t.id === id)
    setSubject(tmpl?.subject ? tmpl.subject.replace('{company}', deal.company || deal.title) : defaultSubject)
  }

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    onProceed({
      dealId: deal.id,
      leadId: deal.lead_id,
      title: deal.title,
      subject: subject.trim() || defaultSubject,
      leadName: leadName.trim() || deal.title,
      leadEmail: leadEmail.trim(),
      amount: deal.amount || 0,
      templateId: templateId || undefined,
      sowTemplateId: sowTemplateId || undefined,
    })
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center modal-backdrop p-4" onMouseDown={onClose}>
      <form
        onSubmit={submit}
        role="dialog"
        aria-modal="true"
        className="w-full max-w-xl max-h-[92vh] flex flex-col rounded-2xl border border-border bg-card shadow-2xl"
        onMouseDown={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-6 pt-5 pb-4 border-b border-border">
          <div className="flex items-start justify-between gap-4">
            <div className="flex items-center gap-3 min-w-0">
              <div className="h-10 w-10 shrink-0 rounded-xl bg-primary/15 text-primary flex items-center justify-center">
                <FileSignature size={20} />
              </div>
              <div className="min-w-0">
                <h2 className="text-lg font-semibold leading-tight">Start a proposal?</h2>
                <p className="text-sm text-muted-foreground">
                  {sourceName ? <>{sourceName} <ArrowRight size={12} className="inline -mt-0.5" /> </> : 'Moved to '}
                  <span className="text-foreground font-medium">{targetName}</span>
                </p>
              </div>
            </div>
            <button type="button" onClick={onClose} aria-label="Close" className="p-1.5 -mr-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted-foreground/10 transition-colors">
              <X size={18} />
            </button>
          </div>

          <div className="mt-4 flex items-center justify-between gap-3 rounded-xl bg-background/60 border border-border px-4 py-3">
            <div className="min-w-0">
              <div className="text-sm font-semibold truncate">{deal.title}</div>
              {deal.company && (
                <div className="text-xs text-muted-foreground flex items-center gap-1 mt-0.5 truncate">
                  <Building2 size={12} />{deal.company}
                </div>
              )}
            </div>
            <div className="text-right shrink-0">
              <div className="text-[11px] uppercase tracking-wider text-muted-foreground">Deal value</div>
              <div className="text-base font-bold">{deal.amount ? inr(deal.amount) : '—'}</div>
            </div>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 min-h-0 overflow-y-auto px-6 py-5 space-y-7">
          <Step n={1} title="Scope of work">
            <SowTemplatePicker value={sowTemplateId} onChange={setSowTemplateId} />
          </Step>

          <Step n={2} title="Email">
            <label className="block">
              <Label>Subject line</Label>
              <input value={subject} onChange={(e) => setSubject(e.target.value)} placeholder={defaultSubject} className="field" />
            </label>
            <label className="block">
              <Label>Start from a template (optional)</Label>
              <select value={templateId} onChange={(e) => pickTemplate(e.target.value)} className="field cursor-pointer">
                <option value="">Blank. Write from scratch</option>
                {templates.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </select>
            </label>
          </Step>

          <Step n={3} title="Recipient">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block">
                <Label>Contact name</Label>
                <input value={leadName} onChange={(e) => setLeadName(e.target.value)} placeholder="Full name" className="field" />
              </label>
              <label className="block">
                <Label>Email</Label>
                <input type="email" value={leadEmail} onChange={(e) => setLeadEmail(e.target.value)} placeholder="name@company.com" className="field" />
              </label>
            </div>
          </Step>
        </div>

        {/* Footer */}
        <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-3 px-6 py-4 border-t border-border bg-background/40 rounded-b-2xl">
          <button type="button" onClick={onClose} className="text-sm text-muted-foreground hover:text-foreground transition-colors text-left">
            Skip. The deal is already moved
          </button>
          <button type="submit" className="button-primary inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-medium rounded-lg">
            Create proposal draft
            <ArrowRight size={15} />
          </button>
        </div>
      </form>
    </div>
  )
}
