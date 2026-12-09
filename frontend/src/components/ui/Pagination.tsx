import { ChevronLeft, ChevronRight } from 'lucide-react'
import clsx from 'clsx'
import { pageRange, pageWindow } from '../../lib/paging'

interface PaginationProps {
  page: number
  pageSize: number
  total: number
  onPageChange: (page: number) => void
  className?: string
}

export function Pagination({ page, pageSize, total, onPageChange, className }: PaginationProps) {
  if (total <= 0) return null
  const pages = Math.max(1, Math.ceil(total / pageSize))
  const current = Math.min(page, pages)
  const { from, to } = pageRange(current, pageSize, total)
  const arrow = (disabled: boolean) =>
    clsx(
      'flex h-12 w-12 items-center justify-center rounded-[16px] transition focus-ring',
      disabled ? 'cursor-not-allowed bg-muted text-muted-foreground/60' : 'bg-card text-primary shadow-clay-sm hover:bg-secondary',
    )

  return (
    <nav aria-label="Pages" className={clsx('flex flex-col items-center gap-2.5 md:flex-row md:justify-between', className)}>
      <span className="text-[13px] font-bold text-muted-foreground">
        Showing {from.toLocaleString()}–{to.toLocaleString()} of {total.toLocaleString()}
      </span>
      <div className="flex items-center gap-2">
        <button type="button" aria-label="Previous page" disabled={current <= 1} onClick={() => onPageChange(current - 1)} className={arrow(current <= 1)}>
          <ChevronLeft size={18} strokeWidth={2.6} aria-hidden="true" />
        </button>
        {pageWindow(current, pages).map((item, index) =>
          item === 'gap' ? (
            <span key={`gap-${index}`} className="w-5 text-center font-extrabold text-muted-foreground" aria-hidden="true">…</span>
          ) : (
            <button
              key={item}
              type="button"
              aria-label={`Page ${item}`}
              aria-current={item === current ? 'page' : undefined}
              onClick={() => onPageChange(item)}
              className={clsx(
                'h-11 min-w-10 rounded-[14px] px-1.5 text-sm font-extrabold transition focus-ring',
                item === current ? 'bg-primary text-primary-foreground shadow-btn' : 'bg-card text-foreground shadow-clay-sm hover:bg-secondary',
              )}
            >
              {item}
            </button>
          ),
        )}
        <button type="button" aria-label="Next page" disabled={current >= pages} onClick={() => onPageChange(current + 1)} className={arrow(current >= pages)}>
          <ChevronRight size={18} strokeWidth={2.6} aria-hidden="true" />
        </button>
      </div>
    </nav>
  )
}
