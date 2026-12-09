import type { CampaignStatus } from '../types'

export type Tone = 'sky' | 'peach' | 'butter' | 'mint' | 'rose' | 'pistachio' | 'muted'

interface ToneClasses {
  tile: string
  strong: string
  ink: string
  onStrong: string
}

export const TONES: Record<Tone, ToneClasses> = {
  sky: { tile: 'bg-tone-sky', strong: 'bg-tone-sky-strong', ink: 'text-tone-sky-ink', onStrong: 'text-white' },
  peach: { tile: 'bg-tone-peach', strong: 'bg-tone-peach-strong', ink: 'text-tone-peach-ink', onStrong: 'text-foreground' },
  butter: { tile: 'bg-tone-butter', strong: 'bg-tone-butter-strong', ink: 'text-tone-butter-ink', onStrong: 'text-foreground' },
  mint: { tile: 'bg-tone-mint', strong: 'bg-tone-mint-strong', ink: 'text-tone-mint-ink', onStrong: 'text-white' },
  rose: { tile: 'bg-tone-rose', strong: 'bg-tone-rose-strong', ink: 'text-tone-rose-ink', onStrong: 'text-foreground' },
  pistachio: { tile: 'bg-tone-pistachio', strong: 'bg-tone-pistachio-strong', ink: 'text-tone-pistachio-ink', onStrong: 'text-foreground' },
  muted: { tile: 'bg-muted', strong: 'bg-muted-foreground', ink: 'text-foreground', onStrong: 'text-white' },
}

const AVATAR_TONES: Tone[] = ['peach', 'sky', 'mint', 'butter', 'rose', 'pistachio']

export function toneFor(seed: string): Tone {
  let hash = 0
  for (const ch of seed) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0
  return AVATAR_TONES[hash % AVATAR_TONES.length]
}

export const CAMPAIGN_STATUS: Record<CampaignStatus, { label: string; tone: Tone }> = {
  draft: { label: 'Draft', tone: 'muted' },
  sending: { label: 'Sending', tone: 'sky' },
  paused: { label: 'Paused', tone: 'butter' },
  completed: { label: 'Sent', tone: 'mint' },
  failed: { label: 'Failed', tone: 'rose' },
}
