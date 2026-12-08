import React, { useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ArrowDownWideNarrow } from 'lucide-react'
import { shortINR, type ColumnStats } from '../lib/pipelineStats'

const fullINR = (n: number) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(n)

interface ColumnTotalBadgeProps {
  stats: ColumnStats
  /** Colour classes for the money meaning (active / won / lost) */
  toneClass: string
  sorted: boolean
  onToggleSort: () => void
}

/** Column total: hover for the breakdown, click to sort the column by amount (highest first).
 *  The breakdown is portalled — the column header clips anything that overflows it. */
const ColumnTotalBadge: React.FC<ColumnTotalBadgeProps> = ({ stats, toneClass, sorted, onToggleSort }) => {
  const ref = useRef<HTMLButtonElement>(null)
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null)

  const show = () => {
    const r = ref.current?.getBoundingClientRect()
    if (!r) return
    const width = 240
    setPos({ top: r.bottom + 8, left: Math.max(8, Math.min(r.right - width, window.innerWidth - width - 8)) })
  }
  const hide = () => setPos(null)

  return (
    <>
      <button
        ref={ref}
        type="button"
        onClick={(e) => { e.stopPropagation(); onToggleSort() }}
        onMouseEnter={show}
        onMouseLeave={hide}
        onFocus={show}
        onBlur={hide}
        aria-pressed={sorted}
        className={`flex items-center gap-1 text-[11px] font-bold px-2 py-1 rounded-full whitespace-nowrap transition-all duration-300 hover:-translate-y-0.5 hover:scale-105 active:scale-95 cursor-pointer relative overflow-hidden group ${toneClass} ${sorted ? 'ring-2 ring-white/30' : ''}`}
      >
        <span className="absolute inset-0 bg-gradient-to-r from-transparent via-white/40 to-transparent translate-x-[-100%] group-hover:animate-[shimmer_1.5s_infinite]" />
        {sorted && <ArrowDownWideNarrow size={11} className="shrink-0" />}
        {/* Short on the badge (₹42.7L); the exact amount is in the breakdown */}
        {shortINR(stats.total)}
      </button>

      {pos && createPortal(
        <div
          className="fixed z-[60] w-60 rounded-lg border border-border bg-card p-3 text-xs shadow-xl animate-fade-in pointer-events-none"
          style={{ top: pos.top, left: pos.left }}
        >
          <div className="flex justify-between font-semibold text-foreground">
            <span>{stats.count} {stats.count === 1 ? 'deal' : 'deals'}</span>
            <span>{fullINR(stats.total)}</span>
          </div>
          <div className="mt-2 space-y-1.5 text-muted-foreground">
            <div className="flex justify-between gap-2"><span>Average deal</span><span className="text-foreground font-medium">{shortINR(stats.average)}</span></div>
            {stats.largest && (
              <div className="flex justify-between gap-2 min-w-0">
                <span className="shrink-0">Largest</span>
                <span className="truncate text-right text-foreground font-medium" title={stats.largest.title}>
                  {shortINR(stats.largest.amount)} · {stats.largest.title}
                </span>
              </div>
            )}
          </div>
          <div className="mt-2 pt-2 border-t border-border text-[10px] text-muted-foreground">
            {sorted ? 'Click to restore the usual order' : 'Click to sort this column by amount'}
          </div>
        </div>,
        document.body,
      )}
    </>
  )
}

export default ColumnTotalBadge
