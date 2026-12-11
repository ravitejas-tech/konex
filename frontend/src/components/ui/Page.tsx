import { useEffect, useRef, type ReactNode } from 'react'
import { ArrowLeft, X, type LucideIcon } from 'lucide-react'
import clsx from 'clsx'
import { IconLink, IconButton } from './Button'
import { IconBlob } from './Card'
import type { Tone } from '../../lib/tones'

interface PageHeaderProps {
  title: string
  subtitle?: ReactNode
  back?: string
  close?: string
  actions?: ReactNode
}

export function PageHeader({ title, subtitle, back, close, actions }: PageHeaderProps) {
  return (
    <header className="flex flex-wrap items-center gap-x-3 gap-y-2">
      {back && <IconLink to={back} icon={ArrowLeft} label="Back" />}
      {close && <IconLink to={close} icon={X} label="Close" />}
      <div className="flex min-w-[6.5rem] flex-1 flex-col gap-0.5">
        <h1 className={clsx('truncate font-display font-semibold leading-tight', back || close ? 'text-[22px]' : 'text-[24px] min-[360px]:text-[26px] md:text-[28px]')}>
          {title}
        </h1>
        {subtitle && <p className="truncate text-[13px] text-muted-foreground md:text-sm">{subtitle}</p>}
      </div>
      {actions && <div className="ml-auto flex shrink-0 items-center gap-2">{actions}</div>}
    </header>
  )
}

export function SectionTitle({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <h2 className="font-display text-[19px] font-medium">{children}</h2>
      {action}
    </div>
  )
}

export function EmptyState({
  icon, tone, title, body, action,
}: { icon: LucideIcon; tone: Tone; title: string; body?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-card bg-secondary px-6 py-10 text-center shadow-clay">
      <IconBlob icon={icon} tone={tone} size="lg" />
      <h2 className="font-display text-lg font-semibold">{title}</h2>
      {body && <p className="max-w-sm text-sm leading-relaxed text-muted-foreground">{body}</p>}
      {action}
    </div>
  )
}

export function Skeleton({ rows = 4, height = 72 }: { rows?: number; height?: number }) {
  return (
    <div className="flex flex-col gap-3" aria-busy="true" aria-label="Loading">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} style={{ height }} className="relative overflow-hidden rounded-tile bg-card/70 shadow-clay-sm">
          <div className="absolute inset-0 -translate-x-full animate-shimmer bg-gradient-to-r from-transparent via-white/70 to-transparent" />
        </div>
      ))}
    </div>
  )
}

export function ActionBar({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <>
      <div className="h-24 md:hidden" aria-hidden="true" />
      <div
        className={clsx(
          'fixed inset-x-0 bottom-0 z-30 flex gap-3 bg-background px-5 pb-[max(22px,env(safe-area-inset-bottom))] pt-4',
          'md:static md:z-auto md:justify-end md:bg-transparent md:px-0 md:pb-0 md:pt-6',
          className,
        )}
      >
        {children}
      </div>
    </>
  )
}

export function ProgressBar({ value, label, className }: { value: number; label?: string; className?: string }) {
  const pct = Math.max(0, Math.min(100, value))
  return (
    <div
      role="progressbar"
      aria-label={label ?? 'Progress'}
      aria-valuenow={Math.round(pct)}
      aria-valuemin={0}
      aria-valuemax={100}
      className={clsx('h-3 overflow-hidden rounded-full bg-muted shadow-well', className)}
    >
      <div className="h-full rounded-full bg-primary shadow-btn transition-[width]" style={{ width: `${pct}%` }} />
    </div>
  )
}

export function ProgressRing({ value, size = 104, caption }: { value: number; size?: number; caption?: string }) {
  const pct = Math.max(0, Math.min(100, value))
  const stroke = Math.round(size * 0.105)
  const r = (size - stroke) / 2
  const c = 2 * Math.PI * r
  return (
    <div className="relative flex shrink-0 flex-col items-center justify-center" style={{ width: size, height: size }} role="img" aria-label={`${Math.round(pct)}% ${caption ?? ''}`.trim()}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="absolute inset-0" aria-hidden="true">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--muted)" strokeWidth={stroke} />
        <circle
          cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--primary)" strokeWidth={stroke} strokeLinecap="round"
          strokeDasharray={c} strokeDashoffset={c * (1 - pct / 100)} transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
      </svg>
      <span className="relative font-display text-[26px] font-semibold leading-none">{Math.round(pct)}%</span>
      {caption && <span className="relative text-[11px] font-bold text-muted-foreground">{caption}</span>}
    </div>
  )
}

interface SheetProps {
  open: boolean
  onClose: () => void
  title: string
  children: ReactNode
  footer?: ReactNode
}

export function Sheet({ open, onClose, title, children, footer }: SheetProps) {
  const panel = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (open) panel.current?.focus()
  }, [open])
  if (!open) return null
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center md:items-center md:p-6" onKeyDown={(event) => event.key === 'Escape' && onClose()}>
      <button type="button" aria-label="Close" className="modal-backdrop absolute inset-0 animate-fade-in" onClick={onClose} />
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        className="relative flex max-h-[90vh] w-full animate-sheet-up flex-col gap-4 overflow-y-auto rounded-t-[34px] bg-secondary px-5 pb-[max(26px,env(safe-area-inset-bottom))] pt-3 shadow-sheet outline-none md:max-w-md md:rounded-card md:p-6"
      >
        <span aria-hidden="true" className="mx-auto h-1.5 w-11 rounded-full bg-border md:hidden" />
        <div className="flex items-center gap-3">
          <h2 className="flex-1 font-display text-xl font-semibold">{title}</h2>
          <IconButton icon={X} label="Close" onClick={onClose} className="hidden md:inline-flex" />
        </div>
        {children}
        {footer && <div className="flex flex-wrap gap-3 pt-1">{footer}</div>}
      </div>
    </div>
  )
}
