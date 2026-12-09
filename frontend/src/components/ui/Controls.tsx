import type { ReactNode } from 'react'
import { Check } from 'lucide-react'
import clsx from 'clsx'

interface Option<T extends string> {
  value: T
  label: string
  count?: number
}

export function Segmented<T extends string>({
  options, value, onChange, label, className,
}: { options: Option<T>[]; value: T; onChange: (value: T) => void; label: string; className?: string }) {
  return (
    <div
      role="tablist"
      aria-label={label}
      className={clsx('grid gap-1 rounded-[18px] bg-muted p-[5px] shadow-well', className)}
      style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}
    >
      {options.map((option) => {
        const active = option.value === value
        return (
          <button
            key={option.value}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(option.value)}
            className={clsx(
              'h-10 rounded-[14px] text-[13px] transition focus-ring',
              active ? 'bg-card font-extrabold text-foreground shadow-clay-sm' : 'font-bold text-muted-foreground hover:text-foreground',
            )}
          >
            {option.label}
            {option.count !== undefined && ` · ${option.count}`}
          </button>
        )
      })}
    </div>
  )
}

export function FilterChips<T extends string>({
  options, value, onChange, label,
}: { options: Option<T>[]; value: T; onChange: (value: T) => void; label: string }) {
  return (
    <div role="tablist" aria-label={label} className="-mx-5 flex gap-2 overflow-x-auto px-5 pb-2 pt-0.5 md:mx-0 md:flex-wrap md:px-0">
      {options.map((option) => {
        const active = option.value === value
        return (
          <button
            key={option.value}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(option.value)}
            className={clsx(
              'h-10 shrink-0 rounded-full px-4 text-[13px] transition focus-ring',
              active ? 'bg-primary font-extrabold text-primary-foreground shadow-btn' : 'bg-card font-bold text-foreground shadow-clay-sm hover:bg-secondary',
            )}
          >
            {option.label}
            {option.count !== undefined && ` · ${option.count}`}
          </button>
        )
      })}
    </div>
  )
}

export function Stepper({ steps, current }: { steps: string[]; current: number }) {
  return (
    <ol aria-label="Steps" className="grid gap-2" style={{ gridTemplateColumns: `repeat(${steps.length}, minmax(0, 1fr))` }}>
      {steps.map((step, index) => {
        const done = index < current
        const active = index === current
        return (
          <li
            key={step}
            aria-current={active ? 'step' : undefined}
            className={clsx(
              'flex flex-col gap-1.5 text-xs',
              active ? 'font-extrabold text-foreground' : done ? 'font-extrabold text-primary' : 'font-bold text-muted-foreground',
            )}
          >
            <span
              className={clsx(
                'h-2 rounded-full',
                active ? 'bg-accent shadow-blob' : done ? 'bg-primary shadow-btn' : 'bg-muted shadow-well',
              )}
            />
            {step}
          </li>
        )
      })}
    </ol>
  )
}

export function CheckRow({
  checked, onChange, title, subtitle, aside, disabled,
}: { checked: boolean; onChange: (checked: boolean) => void; title: ReactNode; subtitle?: ReactNode; aside?: ReactNode; disabled?: boolean }) {
  return (
    <label className={clsx('flex cursor-pointer items-center gap-3 py-3', disabled && 'cursor-not-allowed opacity-60')}>
      <input
        type="checkbox"
        className="peer sr-only"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span
        aria-hidden="true"
        className={clsx(
          'flex h-7 w-7 shrink-0 items-center justify-center rounded-[10px] transition peer-focus-visible:ring-4 peer-focus-visible:ring-primary/30',
          checked ? 'bg-primary text-white shadow-btn' : 'bg-muted shadow-well',
        )}
      >
        {checked && <Check size={16} strokeWidth={3} />}
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="truncate text-[15px] font-extrabold">{title}</span>
        {subtitle && <span className="truncate text-[13px] text-muted-foreground">{subtitle}</span>}
      </span>
      {aside}
    </label>
  )
}
