import { useParams, useNavigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { ArrowLeft, BarChart3 } from 'lucide-react'
import { getRecord } from '../api/records'
import type { VPIEvaluationResult } from '../types'
import VPIEvaluation from '../components/leads/VPIEvaluation'
import { useState } from 'react'
import { getLeadVPIScore } from '../api/scoring'

const LABEL_COLORS: Record<string, string> = {
  'Excellent': 'chip-primary',
  'High': 'chip-accent',
  'Moderate': 'chip-secondary',
  'Low': 'chip-muted',
  'Very Low': 'chip-destructive',
}

export default function LeadVPIPage() {
  const { leadId } = useParams<{ leadId: string }>()
  const navigate = useNavigate()
  const id = leadId ?? ''
  const [latestResult, setLatestResult] = useState<VPIEvaluationResult | null>(null)

  const { data: lead } = useQuery<{ id: string; name: string; company?: string; industry?: string }>({
    queryKey: ['lead', id],
    queryFn: () => getRecord('leads', id),
    enabled: Boolean(id),
  })

  const { data: existingScore } = useQuery<VPIEvaluationResult>({
    queryKey: ['vpi-score', id],
    queryFn: () => getLeadVPIScore(id),
    enabled: Boolean(id),
    retry: false,
  })

  const displayResult = latestResult ?? existingScore

  return (
    <div className="max-w-2xl mx-auto">
      {/* Header */}
      <div className="flex items-center gap-3 mb-6">
        <button
          onClick={() => navigate('/leads')}
          className="p-1.5 rounded-lg border border-border hover:bg-muted transition-colors"
        >
          <ArrowLeft size={15} />
        </button>
        <div className="flex-1">
          <div className="flex items-center gap-2">
            <BarChart3 size={18} className="text-primary" />
            <h1 className="text-xl font-bold">VPI Evaluation</h1>
            {displayResult && (
              <span className={`text-xs font-semibold px-2.5 py-0.5 rounded-full ${LABEL_COLORS[displayResult.label]}`}>
                {displayResult.label} · {displayResult.total_score}/100
              </span>
            )}
          </div>
          {lead && (
            <p className="text-sm text-muted-foreground mt-0.5">
              {lead.name}
              {lead.company ? ` · ${lead.company}` : ''}
              {lead.industry ? ` · ${lead.industry}` : ''}
            </p>
          )}
        </div>
      </div>

      {/* VPI Evaluation Form */}
      <VPIEvaluation leadId={id} onResult={setLatestResult} />
    </div>
  )
}
