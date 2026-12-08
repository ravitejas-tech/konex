import { useEffect, useState } from 'react'
import { Loader2 } from 'lucide-react'

export type AIStage = { label: string; atSeconds: number }

// Seconds since `active` turned true; resets when it turns false.
function useElapsedSeconds(active: boolean) {
  const [seconds, setSeconds] = useState(0)
  useEffect(() => {
    if (!active) { setSeconds(0); return }
    const started = Date.now()
    const id = setInterval(() => setSeconds(Math.floor((Date.now() - started) / 1000)), 500)
    return () => clearInterval(id)
  }, [active])
  return seconds
}

// The server answers in one request, so the steps are timed estimates of what the model is doing,
// not real progress. The elapsed counter and moving bar show the request is still alive.
export function AIProgress({ active, stages, slowAfterSeconds = 60 }: {
  active: boolean
  stages: AIStage[]
  slowAfterSeconds?: number
}) {
  const seconds = useElapsedSeconds(active)
  if (!active) return null

  const currentIndex = stages.reduce((found, stage, i) => (seconds >= stage.atSeconds ? i : found), 0)
  const slow = seconds >= slowAfterSeconds

  return (
    <div role="status" aria-live="polite" className="rounded-md border border-border bg-muted/40 p-3 space-y-2 max-w-md">
      <div className="flex items-center gap-2 text-sm">
        <Loader2 size={14} className="animate-spin text-primary shrink-0" />
        <span className="flex-1">{stages[currentIndex].label}</span>
        <span className="text-xs tabular-nums text-muted-foreground">{seconds}s</span>
      </div>
      <div className="h-1 overflow-hidden rounded-full bg-border">
        <div
          className="h-full rounded-full bg-primary transition-all duration-700"
          style={{ width: `${Math.min(95, ((currentIndex + 1) / stages.length) * 100)}%` }}
        />
      </div>
      <p className="text-xs text-muted-foreground">
        {slow ? 'Still working — this one is taking longer than usual. Please keep this tab open.' : `Step ${currentIndex + 1} of ${stages.length}`}
      </p>
    </div>
  )
}

export const SUGGESTION_STAGES: AIStage[] = [
  { label: 'Reading the campaign brief…', atSeconds: 0 },
  { label: 'Working out audiences and objectives…', atSeconds: 4 },
  { label: 'Planning the timeline phases…', atSeconds: 10 },
  { label: 'Choosing channels and tidying up…', atSeconds: 18 },
]

export const CALENDAR_STAGES: AIStage[] = [
  { label: 'Reading the timeline and channels…', atSeconds: 0 },
  { label: 'Scheduling calendar entries…', atSeconds: 8 },
  { label: 'Writing a post for each platform…', atSeconds: 20 },
  { label: 'Checking tone against the brand voice…', atSeconds: 50 },
  { label: 'Finishing up…', atSeconds: 80 },
]

export const LEARNINGS_STAGES: AIStage[] = [
  { label: 'Reading the outcome you wrote…', atSeconds: 0 },
  { label: 'Pulling out the learnings…', atSeconds: 5 },
  { label: 'Drafting the final list…', atSeconds: 12 },
]

export const POST_STAGES: AIStage[] = [
  { label: 'Reading the post and your instructions…', atSeconds: 0 },
  { label: 'Writing the copy…', atSeconds: 3 },
  { label: 'Polishing…', atSeconds: 8 },
]
