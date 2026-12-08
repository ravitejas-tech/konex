import React, { useState } from 'react'
import { Check, Trophy, XCircle, ArrowRight, X } from 'lucide-react'
import type { PipelineStage } from '../types/pipeline'

interface DealStageStepperProps {
  stages: PipelineStage[]
  current: string
  /** Moves the deal (the page asks for a loss reason when it is "lost") */
  onMove: (slug: string) => void
}

const CLOSED = ['won', 'lost', 'closed_won', 'closed_lost']

// `primary` is a CSS variable, so Tailwind's `primary/NN` opacity classes generate nothing — it is tinted with
// color-mix instead. Class names stay written out in full so Tailwind finds them.
const CHIP = {
  active: 'border-primary bg-[color-mix(in_srgb,var(--primary)_15%,transparent)] text-primary shadow-[0_0_0_3px_color-mix(in_srgb,var(--primary)_20%,transparent)]',
  done: 'border-[color-mix(in_srgb,var(--primary)_35%,transparent)] bg-[color-mix(in_srgb,var(--primary)_6%,transparent)] text-primary hover:-translate-y-px hover:border-[color-mix(in_srgb,var(--primary)_70%,transparent)] hover:bg-[color-mix(in_srgb,var(--primary)_12%,transparent)]',
  todo: 'border-border text-muted-foreground hover:-translate-y-px hover:border-[color-mix(in_srgb,var(--primary)_50%,transparent)] hover:text-foreground',
}
const LINE_DONE = 'bg-[color-mix(in_srgb,var(--primary)_60%,transparent)]'
const DOT_DONE = 'bg-[color-mix(in_srgb,var(--primary)_20%,transparent)]'

/** Where the deal is in the pipeline; click a stage, then confirm, to move it there. */
const DealStageStepper: React.FC<DealStageStepperProps> = ({ stages, current, onMove }) => {
  const [pending, setPending] = useState<PipelineStage | null>(null)
  const ordered = [...stages].sort((a, b) => a.sort_order - b.sort_order)
  const open = ordered.filter((s) => !CLOSED.includes(s.slug))
  const won = ordered.find((s) => s.slug === 'won' || s.slug === 'closed_won')
  const lost = ordered.find((s) => s.slug === 'lost' || s.slug === 'closed_lost')
  const currentIndex = open.findIndex((s) => s.slug === current)
  const isWon = current === won?.slug
  const isLost = current === lost?.slug

  const pick = (stage: PipelineStage) => {
    if (stage.slug === current) return
    setPending(stage)
  }

  return (
    <div className="surface rounded-xl border border-border p-3 shadow-sm">
      <div className="flex items-center gap-1 overflow-x-auto custom-scrollbar pb-0.5">
        {open.map((stage, i) => {
          const done = isWon || (currentIndex >= 0 && i < currentIndex)
          const active = stage.slug === current
          return (
            <React.Fragment key={stage.slug}>
              {i > 0 && <div className={`h-px w-4 shrink-0 transition-colors ${done || active ? LINE_DONE : 'bg-border'}`} />}
              <button
                type="button"
                onClick={() => pick(stage)}
                title={active ? 'Current stage' : `Move to ${stage.name}`}
                className={`flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-all duration-200 active:scale-95 ${
                  active ? CHIP.active : done ? CHIP.done : CHIP.todo
                } ${pending?.slug === stage.slug ? 'ring-2 ring-amber-400/50' : ''}`}
              >
                <span className={`flex h-4 w-4 items-center justify-center rounded-full text-[9px] ${
                  active ? 'bg-primary text-primary-foreground' : done ? DOT_DONE : 'bg-muted'
                }`}>
                  {done ? <Check size={10} /> : i + 1}
                </span>
                {stage.name}
              </button>
            </React.Fragment>
          )
        })}
        <div className="mx-2 h-5 w-px shrink-0 bg-border" />
        {won && (
          <button
            type="button"
            onClick={() => pick(won)}
            title={isWon ? 'Current stage' : 'Mark as won'}
            className={`flex shrink-0 items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-all duration-200 active:scale-95 ${
              isWon ? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-400 ring-2 ring-emerald-500/20'
                : 'border-border text-muted-foreground hover:-translate-y-px hover:border-emerald-500/50 hover:bg-emerald-500/10 hover:text-emerald-400'
            } ${pending?.slug === won.slug ? 'ring-2 ring-amber-400/50' : ''}`}
          >
            <Trophy size={11} /> {won.name}
          </button>
        )}
        {lost && (
          <button
            type="button"
            onClick={() => pick(lost)}
            title={isLost ? 'Current stage' : 'Mark as lost'}
            className={`ml-1 flex shrink-0 items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-all duration-200 active:scale-95 ${
              isLost ? 'border-rose-500/60 bg-rose-500/15 text-rose-400 ring-2 ring-rose-500/20'
                : 'border-border text-muted-foreground hover:-translate-y-px hover:border-rose-500/50 hover:bg-rose-500/10 hover:text-rose-400'
            } ${pending?.slug === lost.slug ? 'ring-2 ring-amber-400/50' : ''}`}
          >
            <XCircle size={11} /> {lost.name}
          </button>
        )}
      </div>

      {pending && (
        <div className="mt-2.5 flex flex-wrap items-center gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200 animate-in fade-in duration-150">
          <span>
            Move this deal to <strong className="font-semibold">{pending.name}</strong>?
            {pending.slug === lost?.slug && ' You will be asked for the reason.'}
          </span>
          <div className="ml-auto flex items-center gap-2">
            <button
              type="button"
              onClick={() => setPending(null)}
              className="flex items-center gap-1 rounded-md border border-border px-2.5 py-1 font-semibold text-muted-foreground hover:bg-muted"
            >
              <X size={11} /> Cancel
            </button>
            <button
              type="button"
              onClick={() => { const s = pending; setPending(null); onMove(s.slug) }}
              className="button-primary flex items-center gap-1 rounded-md px-2.5 py-1 font-semibold"
            >
              Move <ArrowRight size={11} />
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

export default DealStageStepper
