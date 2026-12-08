import React, { useEffect, useState } from 'react'
import { UserCheck, Link2, Undo2 } from 'lucide-react'
import { findLeadMatches, type LeadMatch } from '../lib/dealProposal'

interface LeadMatchHintProps {
  email?: string
  name?: string
  company?: string
  /** Lead the deal is linked to (or will be, on save) */
  leadId?: string | null
  onLink: (leadId: string | null) => void
}

const MATCH_LABEL: Record<LeadMatch['match'], string> = {
  email: 'same email',
  name: 'same name',
  company: 'same company',
}

/** Connects a deal to an existing lead: a lead with the same email is linked automatically
 *  (with undo); same-name / same-company leads are only suggested. Applied when the deal is saved. */
const LeadMatchHint: React.FC<LeadMatchHintProps> = ({ email, name, company, leadId, onLink }) => {
  const [matches, setMatches] = useState<LeadMatch[]>([])
  const [linkedLead, setLinkedLead] = useState<LeadMatch | null>(null)
  // Undone once — don't link the same lead again behind the user's back
  const [dismissed, setDismissed] = useState<string[]>([])

  useEffect(() => {
    if (leadId) return
    const t = setTimeout(() => {
      findLeadMatches({ email: email?.trim(), name: name?.trim(), company: company?.trim() })
        .then((found) => {
          setMatches(found)
          const byEmail = found.filter((m) => m.match === 'email')
          if (byEmail.length === 1 && !dismissed.includes(byEmail[0].id)) {
            setLinkedLead(byEmail[0])
            onLink(byEmail[0].id)
          }
        })
        .catch(() => setMatches([]))
    }, 400)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [email, name, company, leadId, dismissed])

  if (leadId) {
    const lead = linkedLead && linkedLead.id === leadId ? linkedLead : matches.find((m) => m.id === leadId)
    return (
      <div className="flex flex-wrap items-center gap-2 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-[11px] text-emerald-300">
        <UserCheck size={13} className="shrink-0" />
        <span>
          {lead ? (
            <>Linked to lead <strong className="font-semibold">{lead.name}</strong> ({lead.email}) — {MATCH_LABEL[lead.match]}. Saved with the deal.</>
          ) : (
            'Linked to an existing lead — its email and history are connected.'
          )}
        </span>
        {lead && (
          <button
            type="button"
            onClick={() => { setDismissed((d) => [...d, lead.id]); setLinkedLead(null); onLink(null) }}
            className="ml-auto flex items-center gap-1 font-semibold hover:underline"
          >
            <Undo2 size={11} /> Undo
          </button>
        )}
      </div>
    )
  }

  // An undone lead stays here so it can still be linked by hand
  const suggestions = matches
  if (!suggestions.length) return null
  return (
    <div className="rounded-md border border-sky-500/30 bg-sky-500/10 px-3 py-2 text-[11px] text-sky-300 space-y-1.5">
      <div className="font-semibold">Possible existing lead{suggestions.length > 1 ? 's' : ''} for this client:</div>
      {suggestions.map((m) => (
        <div key={m.id} className="flex flex-wrap items-center gap-2">
          <span>
            <strong className="font-semibold">{m.name}</strong> ({m.email}{m.company ? `, ${m.company}` : ''}) — {MATCH_LABEL[m.match]}
          </span>
          <button
            type="button"
            onClick={() => { setLinkedLead(m); onLink(m.id) }}
            className="ml-auto flex items-center gap-1 rounded border border-sky-500/40 px-2 py-0.5 font-semibold hover:bg-sky-500/20"
          >
            <Link2 size={11} /> Link
          </button>
        </div>
      ))}
    </div>
  )
}

export default LeadMatchHint
