import type { AnchorHTMLAttributes, ButtonHTMLAttributes, ReactNode } from 'react'
import { Link, type LinkProps } from 'react-router-dom'
import type { LucideIcon } from 'lucide-react'
import clsx from 'clsx'

export type ButtonVariant = 'primary' | 'secondary' | 'accent' | 'danger' | 'ghost'
export type ButtonSize = 'sm' | 'md' | 'lg'

interface StyleProps {
  variant?: ButtonVariant
  size?: ButtonSize
  icon?: LucideIcon
  iconRight?: LucideIcon
  block?: boolean
}

const VARIANTS: Record<ButtonVariant, string> = {
  primary: 'bg-primary text-primary-foreground shadow-btn hover:brightness-105',
  secondary: 'bg-card text-foreground shadow-clay-sm hover:bg-secondary',
  accent: 'bg-accent text-accent-foreground shadow-blob hover:brightness-105',
  danger: 'bg-card text-destructive shadow-clay-sm hover:bg-secondary',
  ghost: 'text-primary hover:bg-muted',
}

const SIZES: Record<ButtonSize, string> = {
  sm: 'h-10 px-3.5 text-[13px] rounded-[14px]',
  md: 'h-11 px-4 text-sm rounded-control',
  lg: 'h-14 px-6 text-base rounded-[18px]',
}

const ICON_SIZES: Record<ButtonSize, number> = { sm: 16, md: 18, lg: 20 }

function buttonClasses({ variant = 'primary', size = 'md', block }: StyleProps, className?: string) {
  return clsx(
    'inline-flex min-w-0 shrink-0 items-center justify-center gap-2 font-extrabold transition focus-ring',
    'disabled:cursor-not-allowed disabled:opacity-60 active:translate-y-px',
    VARIANTS[variant],
    SIZES[size],
    block && 'w-full',
    className,
  )
}

function Content({ icon: Icon, iconRight: IconRight, size = 'md', children }: StyleProps & { children?: ReactNode }) {
  const px = ICON_SIZES[size]
  return (
    <>
      {Icon && <Icon size={px} strokeWidth={2.4} aria-hidden="true" className="shrink-0" />}
      {children != null && children !== false && <span className="min-w-0 text-center leading-tight line-clamp-2">{children}</span>}
      {IconRight && <IconRight size={px} strokeWidth={2.4} aria-hidden="true" className="shrink-0" />}
    </>
  )
}

export function Button({
  variant, size, icon, iconRight, block, className, children, type = 'button', ...rest
}: StyleProps & ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button type={type} className={buttonClasses({ variant, size, block }, className)} {...rest}>
      <Content icon={icon} iconRight={iconRight} size={size}>{children}</Content>
    </button>
  )
}

export function ButtonLink({
  variant, size, icon, iconRight, block, className, children, ...rest
}: StyleProps & LinkProps) {
  return (
    <Link className={buttonClasses({ variant, size, block }, className)} {...rest}>
      <Content icon={icon} iconRight={iconRight} size={size}>{children}</Content>
    </Link>
  )
}

export function ButtonAnchor({
  variant, size, icon, iconRight, block, className, children, ...rest
}: StyleProps & AnchorHTMLAttributes<HTMLAnchorElement>) {
  return (
    <a className={buttonClasses({ variant, size, block }, className)} {...rest}>
      <Content icon={icon} iconRight={iconRight} size={size}>{children}</Content>
    </a>
  )
}

interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  icon: LucideIcon
  label: string
  variant?: 'secondary' | 'primary' | 'danger'
  size?: 'md' | 'lg'
}

export function IconButton({ icon: Icon, label, variant = 'secondary', size = 'md', className, type = 'button', ...rest }: IconButtonProps) {
  return (
    <button
      type={type}
      aria-label={label}
      title={label}
      className={clsx(
        'inline-flex shrink-0 items-center justify-center transition focus-ring disabled:cursor-not-allowed disabled:opacity-50 active:translate-y-px',
        size === 'lg' ? 'h-12 w-12 rounded-[16px]' : 'h-11 w-11 rounded-[15px]',
        VARIANTS[variant],
        className,
      )}
      {...rest}
    >
      <Icon size={20} strokeWidth={2.3} aria-hidden="true" />
    </button>
  )
}

export function IconLink({ icon: Icon, label, className, ...rest }: Omit<LinkProps, 'children'> & { icon: LucideIcon; label: string }) {
  return (
    <Link
      aria-label={label}
      title={label}
      className={clsx('inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-[15px] bg-card text-foreground shadow-clay-sm transition hover:bg-secondary focus-ring', className)}
      {...rest}
    >
      <Icon size={20} strokeWidth={2.4} aria-hidden="true" />
    </Link>
  )
}
