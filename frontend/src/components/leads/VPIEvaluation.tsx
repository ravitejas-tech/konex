import { useState, useEffect } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import { ChevronDown, ChevronRight, Loader2 } from 'lucide-react'
import { getVPICategories, submitVPIEvaluation, getLeadVPIAnswers } from '../../api/scoring'
import type { VPICategory, VPIAnswerIn, VPIEvaluationResult } from '../../types'

interface Props {
  leadId: string
  onResult?: (result: VPIEvaluationResult) => void
}

const LABEL_COLORS: Record<string, string> = {
  'Excellent': 'text-emerald-600 dark:text-emerald-400',
  'High': 'text-blue-600 dark:text-blue-400',
  'Moderate': 'text-amber-600 dark:text-amber-400',
  'Low': 'text-orange-600 dark:text-orange-400',
  'Very Low': 'text-red-600 dark:text-red-400',
}

const PROGRESS_COLORS: Record<string, string> = {
  'Excellent': 'bg-emerald-500',
  'High': 'bg-blue-500',
  'Moderate': 'bg-amber-500',
  'Low': 'bg-orange-500',
  'Very Low': 'bg-red-500',
}

export default function VPIEvaluation({ leadId, onResult }: Props) {
  const qc = useQueryClient()
  const [answers, setAnswers] = useState<Record<string, string>>({})
  const [result, setResult] = useState<VPIEvaluationResult | null>(null)
  const [expandedCats, setExpandedCats] = useState<Set<string>>(new Set())

  const { data: categories = [], isLoading: catsLoading } = useQuery<VPICategory[]>({
    queryKey: ['vpi-categories'],
    queryFn: getVPICategories,
    staleTime: 5 * 60 * 1000,
  })

  const { data: existingAnswers = [] } = useQuery<VPIAnswerIn[]>({
    queryKey: ['vpi-answers', leadId],
    queryFn: () => getLeadVPIAnswers(leadId),
  })

  // Pre-fill existing answers
  useEffect(() => {
    if (existingAnswers.length > 0) {
      const map: Record<string, string> = {}
      existingAnswers.forEach(a => { map[a.question_id] = a.option_id })
      setAnswers(map)
    }
    // Expand all categories by default
    if (categories.length > 0) {
      setExpandedCats(new Set(categories.map(c => c.id)))
    }
  }, [existingAnswers.length, categories.length])

  const evaluateMutation = useMutation({
    mutationFn: () => submitVPIEvaluation(leadId, { answers: Object.entries(answers).map(([question_id, option_id]) => ({ question_id, option_id })) }),
    onSuccess: (data) => {
      setResult(data)
      onResult?.(data)
      qc.invalidateQueries({ queryKey: ['vpi-answers', leadId] })
      toast.success('VPI Score calculated!')
    },
    onError: () => toast.error('Failed to calculate VPI score'),
  })

  const totalQuestions = categories.flatMap(c => c.questions.filter(q => q.is_active)).length
  const answeredCount = Object.keys(answers).length
  const allAnswered = answeredCount === totalQuestions && totalQuestions > 0

  if (catsLoading) {
    return (
      <div className="flex items-center justify-center py-12">
        <Loader2 size={24} className="animate-spin text-muted-foreground" />
      </div>
    )
  }

  if (result) {
    const pct = (result.total_score / 100) * 100
    return (
      <div className="space-y-5">
        {/* Overall Score */}
        <div className="surface p-5 text-center">
          <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider mb-1">VPI Score</p>
          <div className="text-5xl font-bold mb-1" style={{ color: 'var(--primary)' }}>
            {result.total_score}
            <span className="text-2xl text-muted-foreground">/100</span>
          </div>
          <span className={`text-lg font-semibold ${LABEL_COLORS[result.label] ?? ''}`}>
            {result.label}
          </span>
          {/* Overall progress bar */}
          <div className="mt-3 h-2.5 bg-muted rounded-full overflow-hidden">
            <div
              className={`h-full rounded-full transition-all duration-700 ${PROGRESS_COLORS[result.label] ?? 'bg-primary'}`}
              style={{ width: `${pct}%` }}
            />
          </div>
        </div>

        {/* Category Breakdown */}
        <div className="space-y-3">
          {result.category_scores.map(cat => {
            const catPct = cat.max_score > 0 ? (cat.obtained_score / cat.max_score) * 100 : 0
            return (
              <div key={cat.category_id} className="surface p-4">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-sm font-medium">{cat.category_name}</span>
                  <span className="text-sm font-semibold" style={{ color: 'var(--primary)' }}>
                    {cat.obtained_score} / {cat.max_score}
                  </span>
                </div>
                <div className="h-2 bg-muted rounded-full overflow-hidden">
                  <div
                    className="h-full rounded-full transition-all duration-700 bg-primary"
                    style={{ width: `${catPct}%`, backgroundColor: 'var(--primary)' }}
                  />
                </div>
              </div>
            )
          })}
        </div>

        <button
          onClick={() => setResult(null)}
          className="w-full text-sm text-muted-foreground hover:text-foreground border border-border rounded-lg py-2 transition-colors"
        >
          ← Re-evaluate
        </button>
      </div>
    )
  }

  return (
    <div className="space-y-4">
      {/* Progress indicator */}
      <div className="flex items-center justify-between text-xs text-muted-foreground">
        <span>{answeredCount} of {totalQuestions} answered</span>
        {answeredCount > 0 && (
          <span className="chip-primary px-2 py-0.5 rounded-full text-xs font-medium">
            {Math.round((answeredCount / totalQuestions) * 100)}%
          </span>
        )}
      </div>
      <div className="h-1 bg-muted rounded-full overflow-hidden">
        <div
          className="h-full rounded-full transition-all duration-300"
          style={{ width: `${totalQuestions > 0 ? (answeredCount / totalQuestions) * 100 : 0}%`, backgroundColor: 'var(--primary)' }}
        />
      </div>

      {/* Categories */}
      {categories.filter(c => c.is_active).map(cat => {
        const activeQs = cat.questions.filter(q => q.is_active)
        const catAnswered = activeQs.filter(q => answers[q.id] !== undefined).length
        const isExpanded = expandedCats.has(cat.id)

        return (
          <div key={cat.id} className="surface overflow-hidden">
            <button
              className="w-full flex items-center justify-between px-4 py-3 hover:bg-muted/50 transition-colors"
              onClick={() => {
                const next = new Set(expandedCats)
                if (isExpanded) next.delete(cat.id)
                else next.add(cat.id)
                setExpandedCats(next)
              }}
            >
              <div className="flex items-center gap-2">
                {isExpanded ? <ChevronDown size={14} className="text-muted-foreground" /> : <ChevronRight size={14} className="text-muted-foreground" />}
                <span className="text-sm font-semibold">{cat.name}</span>
                <span className="text-xs text-muted-foreground">({cat.max_score} pts)</span>
              </div>
              <span className={`text-xs font-medium ${catAnswered === activeQs.length ? 'chip-primary' : 'chip-muted'} px-2 py-0.5 rounded-full`}>
                {catAnswered}/{activeQs.length}
              </span>
            </button>

            {isExpanded && (
              <div className="border-t border-border px-4 py-3 space-y-4">
                {cat.description && (
                  <p className="text-xs text-muted-foreground italic">{cat.description}</p>
                )}
                {activeQs.map(q => (
                  <div key={q.id}>
                    <p className="text-sm font-medium mb-2">{q.text}</p>
                    <div className="flex flex-wrap gap-2">
                      {q.options.map(opt => {
                        const isSelected = answers[q.id] === opt.id
                        return (
                          <button
                            key={opt.id}
                            onClick={() => setAnswers(prev => ({ ...prev, [q.id]: opt.id }))}
                            className={`text-xs px-3 py-1.5 rounded-lg border transition-all ${
                              isSelected
                                ? 'border-primary bg-primary/10 text-primary font-semibold'
                                : 'border-border hover:border-primary/50 hover:bg-muted'
                            }`}
                          >
                            {opt.label}
                            {opt.score_value > 0 && (
                              <span className="ml-1 opacity-60">+{opt.score_value}</span>
                            )}
                          </button>
                        )
                      })}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )
      })}

      <button
        onClick={() => evaluateMutation.mutate()}
        disabled={!allAnswered || evaluateMutation.isPending}
        className="w-full button-primary py-2.5 rounded-lg text-sm font-semibold disabled:opacity-40 transition-all"
      >
        {evaluateMutation.isPending ? (
          <span className="flex items-center justify-center gap-2">
            <Loader2 size={14} className="animate-spin" /> Calculating…
          </span>
        ) : !allAnswered ? (
          `Answer all questions to calculate (${totalQuestions - answeredCount} remaining)`
        ) : (
          'Calculate VPI Score →'
        )}
      </button>
    </div>
  )
}
