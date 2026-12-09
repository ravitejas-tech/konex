import { useId, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react'
import { Search } from 'lucide-react'
import clsx from 'clsx'

interface FieldShellProps {
  label: string
  hint?: ReactNode
  error?: string
  optional?: boolean
  id: string
  children: ReactNode
}

function FieldShell({ label, hint, error, optional, id, children }: FieldShellProps) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-bold">
        {label}
        {optional && <span className="ml-1.5 font-semibold text-muted-foreground">optional</span>}
      </label>
      {children}
      {error ? (
        <span id={`${id}-error`} className="text-[13px] font-bold text-destructive">{error}</span>
      ) : hint ? (
        <span id={`${id}-hint`} className="text-[13px] text-muted-foreground">{hint}</span>
      ) : null}
    </div>
  )
}

type Common = { label: string; hint?: ReactNode; error?: string; optional?: boolean }

export function TextField({ label, hint, error, optional, id, className, ...rest }: Common & InputHTMLAttributes<HTMLInputElement>) {
  const auto = useId()
  const fieldId = id ?? auto
  return (
    <FieldShell label={label} hint={hint} error={error} optional={optional} id={fieldId}>
      <input
        id={fieldId}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${fieldId}-error` : hint ? `${fieldId}-hint` : undefined}
        className={clsx('field h-[52px]', className)}
        {...rest}
      />
    </FieldShell>
  )
}

export function TextArea({ label, hint, error, optional, id, className, rows = 6, ...rest }: Common & TextareaHTMLAttributes<HTMLTextAreaElement>) {
  const auto = useId()
  const fieldId = id ?? auto
  return (
    <FieldShell label={label} hint={hint} error={error} optional={optional} id={fieldId}>
      <textarea
        id={fieldId}
        rows={rows}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${fieldId}-error` : hint ? `${fieldId}-hint` : undefined}
        className={clsx('field font-normal leading-relaxed', className)}
        {...rest}
      />
    </FieldShell>
  )
}

export function SelectField({ label, hint, error, optional, id, className, children, ...rest }: Common & SelectHTMLAttributes<HTMLSelectElement>) {
  const auto = useId()
  const fieldId = id ?? auto
  return (
    <FieldShell label={label} hint={hint} error={error} optional={optional} id={fieldId}>
      <select
        id={fieldId}
        aria-invalid={error ? true : undefined}
        className={clsx('field h-[52px] appearance-none bg-[length:18px] bg-[right_14px_center] bg-no-repeat pr-10', className)}
        style={{ backgroundImage: "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%235B6878' stroke-width='2.4' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M6 9l6 6 6-6'/%3E%3C/svg%3E\")" }}
        {...rest}
      >
        {children}
      </select>
    </FieldShell>
  )
}

export function SearchField({
  value, onChange, placeholder, label = 'Search', className,
}: { value: string; onChange: (value: string) => void; placeholder: string; label?: string; className?: string }) {
  return (
    <div className={clsx('relative', className)}>
      <Search size={20} strokeWidth={2.2} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
      <input
        type="search"
        aria-label={label}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        className="field h-[52px] pl-12"
      />
    </div>
  )
}
