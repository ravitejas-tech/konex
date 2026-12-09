import type { HTMLAttributes, ReactNode } from 'react'
import type { LucideIcon } from 'lucide-react'
import clsx from 'clsx'
import { TONES, toneFor, type Tone } from '../../lib/tones'

interface CardProps extends HTMLAttributes<HTMLDivElement> {
  variant?: 'raised' | 'soft' | 'row' | 'tone'
  tone?: Tone
  padded?: boolean
}

export function Card({ variant = 'raised', tone = 'mint', padded = true, className, ...rest }: CardProps) {
  return (
    <div
      className={clsx(
        variant === 'raised' && 'rounded-card bg-card shadow-clay',
        variant === 'soft' && 'rounded-card bg-secondary shadow-clay',
        variant === 'row' && 'rounded-tile bg-card shadow-clay-sm',
        variant === 'tone' && clsx('rounded-card shadow-tile', TONES[tone].tile),
        padded && (variant === 'row' ? 'p-3.5' : 'p-4 md:p-5'),
        className,
      )}
      {...rest}
    />
  )
}

export function IconBlob({ icon: Icon, tone, size = 'md' }: { icon: LucideIcon; tone: Tone; size?: 'sm' | 'md' | 'lg' }) {
  const box = size === 'sm' ? 'h-8 w-8 rounded-[10px]' : size === 'lg' ? 'h-12 w-12 rounded-[17px]' : 'h-11 w-11 rounded-[15px]'
  return (
    <span className={clsx('inline-flex shrink-0 items-center justify-center shadow-blob', box, TONES[tone].strong, TONES[tone].onStrong)}>
      <Icon size={size === 'sm' ? 16 : 21} strokeWidth={2.3} aria-hidden="true" />
    </span>
  )
}

export function StatTile({ tone, value, label, hint }: { tone: Tone; value: ReactNode; label: string; hint?: ReactNode }) {
  return (
    <div className={clsx('flex flex-col gap-1 rounded-[24px] p-3.5 shadow-tile', TONES[tone].tile)}>
      <span className="font-display text-[28px] font-semibold leading-tight">{value}</span>
      <span className="text-[13px] font-extrabold">{label}</span>
      {hint && <span className={clsx('text-xs font-bold', TONES[tone].ink)}>{hint}</span>}
    </div>
  )
}

export function StatusPill({ tone, children, className }: { tone: Tone; children: ReactNode; className?: string }) {
  return (
    <span
      className={clsx(
        'inline-flex shrink-0 items-center rounded-full px-3 py-1 text-[11px] font-extrabold shadow-tile',
        TONES[tone].tile,
        TONES[tone].ink,
        className,
      )}
    >
      {children}
    </span>
  )
}

export function Avatar({ name, size = 44, tone }: { name: string; size?: number; tone?: Tone }) {
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('') || '?'
  const resolved = tone ?? toneFor(name)
  return (
    <span
      aria-hidden="true"
      style={{ width: size, height: size, fontSize: Math.round(size * 0.32) }}
      className={clsx('inline-flex shrink-0 items-center justify-center rounded-[34%] font-extrabold text-foreground shadow-blob', TONES[resolved].tile)}
    >
      {initials}
    </span>
  )
}
