import React from 'react'
import { Briefcase, Trophy, AlertTriangle, Target, X } from 'lucide-react'
import { shortINR, SUMMARY_FILTERS, type PipelineSummary, type SummaryBucket } from '../lib/pipelineStats'

type ChipKey = keyof typeof SUMMARY_FILTERS

const CHIPS: Record<ChipKey, { label: string; icon: React.ElementType; tone: string; active: string; iconTone: string; bar: string }> = {
  active: {
    label: 'Active Pipeline',
    icon: Briefcase,
    tone: 'text-blue-400 bg-blue-500/15 border-blue-500/30 hover:bg-blue-500/25',
    active: 'ring-2 ring-blue-400/60 bg-blue-500/25',
    iconTone: 'text-blue-400',
    bar: 'bg-blue-400',
  },
  won: {
    label: 'Closed Won',
    icon: Trophy,
    tone: 'text-emerald-400 bg-emerald-500/15 border-emerald-500/30 hover:bg-emerald-500/25',
    active: 'ring-2 ring-emerald-400/60 bg-emerald-500/25',
    iconTone: 'text-emerald-400',
    bar: 'bg-emerald-400',
  },
  lost: {
    label: 'Closed Lost',
    icon: AlertTriangle,
    tone: 'text-rose-400 bg-rose-500/15 border-rose-500/30 hover:bg-rose-500/25',
    active: 'ring-2 ring-rose-400/60 bg-rose-500/25',
    iconTone: 'text-rose-400',
    bar: 'bg-rose-400',
  },
}

const fullINR = (n: number) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(n)

interface PipelineSummaryBarProps {
  summary: PipelineSummary
  /** Current "All deals" filter ('All deals' | 'Open deals' | 'Won deals' | 'Lost deals') */
  activeFilter: string
  onFilter: (filter: string) => void
}

/** Pipeline totals as filter chips: click to show only those deals, hover for the per-stage split. */
const PipelineSummaryBar: React.FC<PipelineSummaryBarProps> = ({ summary, activeFilter, onFilter }) => {
  const winTone =
    summary.winRate === null ? 'text-muted-foreground' : summary.winRate >= 50 ? 'text-emerald-400' : summary.winRate >= 25 ? 'text-amber-400' : 'text-rose-400'

  return (
    <div className="flex items-center gap-3 sm:gap-5 text-muted-foreground flex-wrap">
      {(Object.keys(CHIPS) as ChipKey[]).map((key, i) => {
        const chip = CHIPS[key]
        const data: SummaryBucket = summary[key]
        const filter = SUMMARY_FILTERS[key]
        const selected = activeFilter === filter
        const Icon = chip.icon
        return (
          <React.Fragment key={key}>
            {i > 0 && <div className="w-px h-5 bg-border hidden sm:block" />}
            <div className="relative group/chip flex items-center gap-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                <Icon size={14} className={`${chip.iconTone} shrink-0`} /> {chip.label}:
              </span>
              <button
                type="button"
                onClick={() => onFilter(selected ? 'All deals' : filter)}
                aria-pressed={selected}
                title={selected ? 'Show all deals' : `Show only ${chip.label.toLowerCase()} deals`}
                className={`flex items-center gap-1.5 text-xs font-bold border px-3 py-1.5 rounded-full whitespace-nowrap transition-all active:scale-95 ${chip.tone} ${selected ? chip.active : ''}`}
              >
                {shortINR(data.amount)}
                <span className="font-semibold opacity-75">· {data.count} {data.count === 1 ? 'deal' : 'deals'}</span>
                {selected && <X size={11} className="opacity-80" />}
              </button>

              {/* Hover: full amount and the split per stage */}
              <div className="pointer-events-none absolute left-0 top-full z-40 mt-2 w-64 rounded-lg border border-border bg-card p-3 text-xs shadow-xl opacity-0 translate-y-1 transition-all duration-150 group-hover/chip:opacity-100 group-hover/chip:translate-y-0">
                <div className="flex justify-between font-semibold text-foreground">
                  <span>{chip.label}</span>
                  <span>{fullINR(data.amount)}</span>
                </div>
                {data.byStage.length > 0 ? (
                  <div className="mt-2 space-y-1.5">
                    {data.byStage.map((s) => (
                      <div key={s.slug}>
                        <div className="flex justify-between gap-2">
                          <span className="text-muted-foreground truncate">{s.name} <span className="opacity-70">({s.count})</span></span>
                          <span className="text-foreground font-medium">{shortINR(s.amount)}</span>
                        </div>
                        <div className="mt-0.5 h-1 rounded-full bg-muted overflow-hidden">
                          <div
                            className={`h-full rounded-full ${chip.bar}`}
                            style={{ width: `${data.amount > 0 ? Math.max(4, (s.amount / data.amount) * 100) : 0}%` }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="mt-1.5 text-muted-foreground">No deals here yet.</div>
                )}
                <div className="mt-2 pt-2 border-t border-border text-[10px] text-muted-foreground">
                  {selected ? 'Click to show all deals' : 'Click to show only these deals'}
                </div>
              </div>
            </div>
          </React.Fragment>
        )
      })}

      <div className="w-px h-5 bg-border hidden sm:block" />
      <div
        className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider"
        title="Won deals ÷ closed (won + lost) deals"
      >
        <Target size={14} className={`${winTone} shrink-0`} /> Win rate:
        <span className={`font-bold normal-case ${winTone}`}>
          {summary.winRate === null ? '—' : `${summary.winRate}%`}
        </span>
      </div>
    </div>
  )
}

export default PipelineSummaryBar
