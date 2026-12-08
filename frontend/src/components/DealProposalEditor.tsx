import React from 'react'
import DealProposalSection from './DealProposalSection'
import LeadMatchHint from './LeadMatchHint'
import { dealFieldsFromPdf } from '../lib/dealProposal'
import type { DealProposalEditor as Editor } from '../lib/useDealProposalEditor'
import type { PipelineItem } from '../types/pipeline'

interface DealProposalEditorProps {
  editor: Editor
  dealId: string
  form: Partial<PipelineItem>
  setForm: React.Dispatch<React.SetStateAction<Partial<PipelineItem>>>
}

/** "Proposal & Commercial Details" of an Edit Deal form, with the matching-lead hint. */
const DealProposalEditor: React.FC<DealProposalEditorProps> = ({ editor, dealId, form, setForm }) => {
  if (!editor.show) return null
  if (editor.loading) {
    return <div className="pt-4 border-t border-slate-100 dark:border-border text-xs text-muted-foreground">Loading proposal…</div>
  }
  if (editor.error) {
    return <div className="pt-4 border-t border-slate-100 dark:border-border text-xs text-red-400">{editor.error}</div>
  }
  return (
    <DealProposalSection
      key={dealId}
      deal={form}
      draft={editor.draft}
      onChange={editor.setDraft}
      savedProposal={editor.proposal}
      readOnly={editor.readOnly}
      onPdfRead={(extracted) => setForm((prev) => ({ ...prev, ...dealFieldsFromPdf(prev, extracted) }))}
    >
      <LeadMatchHint
        email={form.contact_email}
        name={form.contact_name}
        company={form.company}
        leadId={form.lead_id}
        onLink={(leadId) => setForm((prev) => ({ ...prev, lead_id: leadId ?? undefined }))}
      />
    </DealProposalSection>
  )
}

export default DealProposalEditor
