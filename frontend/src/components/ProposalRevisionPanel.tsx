import { useEffect, useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { FilePenLine, Send, Trash2, Edit3, ListChecks, Loader2 } from 'lucide-react'
import toast from 'react-hot-toast'
import api from '../api/proposals'
import { useAuthStore } from '../store/auth'
import type { ProposalVersion } from '../types'
import type { NativeProposal as Proposal } from '../api/proposals'
import {
  defaultRevisionDeadline, defaultRevisionReminder, fillProposalVariables, htmlToText, textToHtml, toLocalInputValue,
} from '../lib/proposalVersions'
import { useEmailTemplates } from '../lib/useEmailTemplates'

interface ProposalRevisionPanelProps {
  proposal: Proposal
  /** The unsent version row for proposal.current_version (holds the default reply email) */
  draftVersion?: ProposalVersion
  onOpenEditor: () => void
  onChanged: () => void
}

/** Shown while a revision (v2+) is being drafted: edit the PDF, describe the
 *  change, then submit for authority approval (or send directly as authority). */
export default function ProposalRevisionPanel({ proposal, draftVersion, onOpenEditor, onChanged }: ProposalRevisionPanelProps) {
  const { user } = useAuthStore()
  const isAuthority = Boolean(user?.modules?.includes('proposal_approval'))
  const n = proposal.current_version

  const [changeNote, setChangeNote] = useState('')
  const [message, setMessage] = useState('')
  const [templateId, setTemplateId] = useState('')
  const { data: templates = [] } = useEmailTemplates()
  const [deadline, setDeadline] = useState('')
  const [reminder, setReminder] = useState('')

  useEffect(() => {
    const d = defaultRevisionDeadline(proposal)
    setDeadline(toLocalInputValue(d))
    setReminder(toLocalInputValue(defaultRevisionReminder(d)))
  }, [proposal.id, n])

  useEffect(() => {
    if (draftVersion && !message) setMessage(htmlToText(draftVersion.body_html))
  }, [draftVersion])

  // An empty id restores the default revision message the backend drafted
  const applyTemplate = (id: string) => {
    setTemplateId(id)
    const body = templates.find((t) => String(t.id) === id)?.body_html ?? draftVersion?.body_html ?? ''
    setMessage(fillProposalVariables(htmlToText(body), proposal))
  }

  const onErr = (err: any) => toast.error(err?.response?.data?.detail || 'Action failed')

  const submitMutation = useMutation({
    mutationFn: () => api.post(`/proposals/${proposal.id}/submit-revision`, {
      change_note: changeNote,
      body_html: textToHtml(message),
      deadline: new Date(deadline).toISOString(),
      reminder_date: reminder ? new Date(reminder).toISOString() : null,
    }),
    onSuccess: () => {
      toast.success(isAuthority ? `Revision v${n} sent in the original email thread` : `Revision v${n} submitted for authority approval`)
      onChanged()
    },
    onError: onErr,
  })

  const discardMutation = useMutation({
    mutationFn: () => api.post(`/proposals/${proposal.id}/revise/cancel`),
    onSuccess: () => { toast.success(`Revision v${n} discarded`); onChanged() },
    onError: onErr,
  })

  const handleSubmit = () => {
    if (!changeNote.trim()) { toast.error('Describe what changed in this revision'); return }
    if (!message.trim()) { toast.error('Write the email message for the client'); return }
    if (!deadline || new Date(deadline) <= new Date()) { toast.error('Set a response deadline in the future'); return }
    if (reminder && new Date(reminder) > new Date(deadline)) { toast.error('Reminder must be on or before the deadline'); return }
    submitMutation.mutate()
  }

  const handleDiscard = () => {
    if (window.confirm(`Discard revision v${n}? PDF edits made since v${n - 1} will be lost.`)) discardMutation.mutate()
  }

  const busy = submitMutation.isPending || discardMutation.isPending

  return (
    <div className="surface p-5 mb-4 border border-primary/30">
      <div className="flex items-start justify-between gap-3 flex-wrap mb-4">
        <div>
          <h2 className="text-sm font-bold flex items-center gap-2">
            <FilePenLine size={15} className="text-primary" /> Revision v{n} — draft
          </h2>
          <p className="text-xs text-muted-foreground mt-1">
            Update the SOW PDF, then {isAuthority ? 'send it' : 'submit it for authority approval'}. It goes out as a
            reply in the original email thread with the revised PDF attached.
          </p>
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={onOpenEditor}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border border-primary/40 text-primary hover:bg-primary/10 transition-colors"
          >
            <Edit3 size={12} /> Edit PDF
          </button>
          <button
            type="button"
            onClick={handleDiscard}
            disabled={busy}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border border-border text-muted-foreground hover:text-destructive transition-colors disabled:opacity-50"
          >
            <Trash2 size={12} /> Discard
          </button>
        </div>
      </div>

      <div className="mb-4 p-3 rounded-lg bg-muted/40 border border-border">
        <p className="text-xs font-semibold flex items-center gap-1.5 mb-1.5">
          <ListChecks size={12} className="text-primary" /> Changes since v{n - 1}
        </p>
        {proposal.revision_changes.length === 0 ? (
          <p className="text-xs text-muted-foreground">No changes yet — open the PDF editor to update scope or pricing.</p>
        ) : (
          <ul className="text-xs text-foreground space-y-0.5 list-disc ml-4">
            {proposal.revision_changes.map((c) => <li key={c}>{c}</li>)}
          </ul>
        )}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <div className="md:col-span-2">
          <label className="block text-xs font-medium text-muted-foreground mb-1">
            What changed and why <span className="text-destructive">*</span>
          </label>
          <input
            value={changeNote}
            onChange={(e) => setChangeNote(e.target.value)}
            placeholder="e.g. Reduced scope and 10% discount after call on Oct 9"
            className="input h-9 text-sm w-full"
          />
        </div>
        <div className="md:col-span-2">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 mb-1">
            <label className="block text-xs font-medium text-muted-foreground">
              Email to client — <span className="font-normal">{draftVersion?.subject}</span>
            </label>
            <select
              value={templateId}
              onChange={(e) => applyTemplate(e.target.value)}
              aria-label="Email template"
              className="input h-8 text-xs w-full sm:w-60 cursor-pointer"
            >
              <option value="">Default revision message</option>
              {templates.map((t) => (
                <option key={t.id} value={t.id}>{t.name}</option>
              ))}
            </select>
          </div>
          <textarea
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            rows={6}
            className="input w-full text-sm resize-y"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-muted-foreground mb-1">
            New response deadline <span className="text-destructive">*</span>
          </label>
          <input type="datetime-local" value={deadline} onChange={(e) => setDeadline(e.target.value)} className="input h-9 text-sm w-full" />
        </div>
        <div>
          <label className="block text-xs font-medium text-muted-foreground mb-1">Follow-up reminder</label>
          <input type="datetime-local" value={reminder} onChange={(e) => setReminder(e.target.value)} className="input h-9 text-sm w-full" />
        </div>
      </div>

      <div className="flex justify-end mt-4">
        <button
          type="button"
          onClick={handleSubmit}
          disabled={busy}
          className="button-primary px-5 py-2 rounded-lg text-sm font-semibold flex items-center gap-2 disabled:opacity-60"
        >
          {submitMutation.isPending ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />}
          {isAuthority ? `Approve & send v${n} to client` : `Submit v${n} for approval`}
        </button>
      </div>
    </div>
  )
}
