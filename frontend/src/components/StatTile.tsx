import type { ReactNode } from 'react'

interface Props {
  label: string
  value: string | number
  hint?: ReactNode
  tone?: 'warn'
  onClick?: () => void
  active?: boolean
}

export default function StatTile({ label, value, hint, tone, onClick, active }: Props) {
  const Tag = onClick ? 'button' : 'div'
  return (
    <Tag
      onClick={onClick}
      className={`surface text-left px-4 py-3 ${onClick ? 'hover:bg-muted/50 transition-colors cursor-pointer' : ''} ${active ? 'ring-2 ring-ring' : ''}`}
    >
      <div className="text-xs text-muted-foreground font-medium">{label}</div>
      <div className={`text-2xl font-bold mt-0.5 ${tone === 'warn' ? 'text-destructive' : ''}`}>{value}</div>
      {hint && <div className="text-xs text-muted-foreground mt-0.5">{hint}</div>}
    </Tag>
  )
}
