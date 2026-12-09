import { useId, useState, type InputHTMLAttributes, type ReactNode } from 'react'
import { Eye, EyeOff } from 'lucide-react'
import clsx from 'clsx'

interface PasswordFieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> {
  label: string
  hint?: ReactNode
  error?: string
  action?: ReactNode
  visible?: boolean
  onVisibleChange?: (visible: boolean) => void
}

export function PasswordField({
  label, hint, error, action, visible, onVisibleChange, id, className, ...rest
}: PasswordFieldProps) {
  const auto = useId()
  const fieldId = id ?? auto
  const [ownVisible, setOwnVisible] = useState(false)
  const shown = visible ?? ownVisible
  const toggle = () => {
    if (onVisibleChange) onVisibleChange(!shown)
    else setOwnVisible(!shown)
  }

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between gap-3">
        <label htmlFor={fieldId} className="text-sm font-bold">{label}</label>
        {action}
      </div>
      <div className="relative">
        <input
          id={fieldId}
          type={shown ? 'text' : 'password'}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${fieldId}-error` : hint ? `${fieldId}-hint` : undefined}
          className={clsx('field h-[52px] pr-14', className)}
          {...rest}
        />
        <button
          type="button"
          onClick={toggle}
          aria-label={shown ? 'Hide password' : 'Show password'}
          aria-pressed={shown}
          title={shown ? 'Hide password' : 'Show password'}
          className="absolute right-1.5 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-[14px] bg-card text-muted-foreground shadow-clay-sm transition hover:text-foreground focus-ring"
        >
          {shown ? <EyeOff size={19} strokeWidth={2.2} aria-hidden="true" /> : <Eye size={19} strokeWidth={2.2} aria-hidden="true" />}
        </button>
      </div>
      {error ? (
        <span id={`${fieldId}-error`} className="text-[13px] font-bold text-destructive">{error}</span>
      ) : hint ? (
        <span id={`${fieldId}-hint`} className="text-[13px] text-muted-foreground">{hint}</span>
      ) : null}
    </div>
  )
}
