import clsx from 'clsx'
import { Globe } from 'lucide-react'
import { sourceDisplay } from '../lib/dealCard'

interface SourceStyle {
  label: string
  className: string
}

const NEUTRAL = 'bg-muted-foreground/10 text-muted-foreground border-muted-foreground/20'

/** Short label and colour for the sources Scoutr itself writes; anything else stays neutral. */
const sourceStyle = (source: string): SourceStyle => {
  const value = source.trim()
  const key = value.toLowerCase()
  if (key === 'explee') return { label: 'Explee', className: 'bg-violet-500/15 text-violet-400 border-violet-500/30' }
  if (key.endsWith('.csv')) return { label: 'CSV', className: 'bg-sky-500/15 text-sky-400 border-sky-500/30' }
  if (key === 'website contact form') return { label: 'Website', className: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30' }
  if (key === 'lead qualification tag') return { label: 'Lead tag', className: NEUTRAL }
  return { label: value, className: NEUTRAL }
}

/** Where a lead or deal came from, as a small pill. Renders nothing without a source. */
export default function SourcePill({ source, className }: { source?: string | null; className?: string }) {
  const display = sourceDisplay(source)
  if (!display || !source) return null
  const pill = clsx(
    'inline-flex items-center gap-1 max-w-[10rem] px-2 py-0.5 rounded-full border text-[10px] font-semibold leading-4 align-middle',
    className,
  )
  if (display.href) {
    return (
      <a
        href={display.href}
        target="_blank"
        rel="noopener noreferrer"
        onClick={(e) => e.stopPropagation()}
        title={`Source: ${source}`}
        className={clsx(pill, NEUTRAL, 'hover:text-primary hover:border-primary/40')}
      >
        <Globe size={10} className="shrink-0" />
        <span className="truncate">{display.label}</span>
      </a>
    )
  }
  const style = sourceStyle(source)
  return (
    <span title={`Source: ${source}`} className={clsx(pill, style.className)}>
      <span className="truncate">{style.label}</span>
    </span>
  )
}
