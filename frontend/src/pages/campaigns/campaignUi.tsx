import { Check, Clock, Pause, Pencil, Send, TriangleAlert, X, type LucideIcon } from 'lucide-react'
import clsx from 'clsx'
import { Button, EmptyState } from '../../components/ui'
import { apiMessage } from '../../lib/apiMessage'
import { parseDate, shortDate, shortTime } from '../../lib/format'
import { CAMPAIGN_STATUS, TONES } from '../../lib/tones'
import type { CampaignStatus } from '../../types'

const STATUS_ICONS: Record<CampaignStatus, LucideIcon> = {
  draft: Pencil,
  sending: Send,
  paused: Pause,
  completed: Check,
  failed: X,
}

export function StatusIcon({ status }: { status: CampaignStatus }) {
  const tone = TONES[CAMPAIGN_STATUS[status].tone]
  const Icon = STATUS_ICONS[status]
  const strong = status === 'sending'
  return (
    <span
      aria-hidden="true"
      className={clsx(
        'flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-[14px]',
        strong ? clsx('shadow-blob', tone.strong, tone.onStrong) : clsx('shadow-tile', tone.tile, tone.ink),
      )}
    >
      <Icon size={20} strokeWidth={status === 'completed' || status === 'failed' ? 2.8 : 2.2} />
    </span>
  )
}

export type RecipientState = 'sent' | 'failed' | 'waiting'

export function RecipientIcon({ state }: { state: RecipientState }) {
  const Icon = state === 'sent' ? Check : state === 'failed' ? X : Clock
  return (
    <span
      aria-hidden="true"
      className={clsx(
        'flex h-[30px] w-[30px] shrink-0 items-center justify-center rounded-[10px]',
        state === 'sent' && 'bg-tone-mint text-tone-mint-ink shadow-tile',
        state === 'failed' && 'bg-tone-rose text-tone-rose-ink shadow-tile',
        state === 'waiting' && 'bg-muted text-muted-foreground shadow-well',
      )}
    >
      <Icon size={16} strokeWidth={state === 'waiting' ? 2.6 : 3} />
    </span>
  )
}

export function when(value?: string | null): string {
  const date = parseDate(value)
  if (!date) return ''
  return date.toDateString() === new Date().toDateString() ? shortTime(value) : `${shortDate(value)}, ${shortTime(value)}`
}

export function ErrorState({ title, error, onRetry, retrying }: { title: string; error: unknown; onRetry: () => void; retrying?: boolean }) {
  return (
    <EmptyState
      icon={TriangleAlert}
      tone="rose"
      title={title}
      body={apiMessage(error, 'Check your connection and try again.')}
      action={
        <Button variant="secondary" onClick={onRetry} disabled={retrying}>
          {retrying ? 'Trying again…' : 'Retry'}
        </Button>
      }
    />
  )
}

export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`)
}

export function aboutDuration(minutes: number): string {
  if (minutes <= 1) return 'about a minute'
  if (minutes < 60) return `about ${minutes} minutes`
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  const h = `${hours} ${hours === 1 ? 'hour' : 'hours'}`
  return rest ? `about ${h} ${rest} min` : `about ${h}`
}
