import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Sparkles, RefreshCw, GraduationCap } from 'lucide-react'
import LearningsModal from '../components/LearningsModal'
import { isAxiosError } from 'axios'
import { ArrowLeft, ArrowRight, Check, Lock, CalendarRange } from 'lucide-react'
import { getRecord } from '../api/records'
import { draftCampaignLearnings, saveCampaignLearnings, suggestCampaignPlan } from '../api/campaignAI'
import { AIProgress, SUGGESTION_STAGES } from '../components/AIProgress'
import CampaignChannelsStep from '../components/CampaignChannelsStep'
import CampaignCalendarStep from '../components/CampaignCalendarStep'
import CampaignPostsStage from '../components/CampaignPostsStage'
import type { Campaign } from '../types'

interface WorkflowStep {
  key: string
  label: string
  summary: string
}

// Order matters: each step unlocks the next. Only "brief" is built so far.
const STEPS: WorkflowStep[] = [
  { key: 'brief',    label: 'Brief',               summary: 'Review the campaign goals and timeline' },
  { key: 'suggestions', label: 'Timeline suggestions', summary: 'Claude reads the brief and proposes a phased timeline, audiences, platforms and themes' },
  { key: 'channels', label: 'Audience & channels', summary: 'Pick social platforms and who we speak to on each' },
  { key: 'calendar', label: 'Calendar plan',       summary: 'Generate the campaign entries on the marketing calendar' },
  { key: 'content',  label: 'Content',             summary: 'Posts that still need writing, or rework after feedback' },
  { key: 'approval', label: 'Approval',            summary: 'Every post waits here until a human approves it' },
  { key: 'publish',  label: 'Publish',             summary: 'Schedule approved posts and record them once they are live' },
]

const BUILT_STEPS = new Set(['brief', 'suggestions', 'channels', 'calendar', 'content', 'approval', 'publish'])

function formatDate(value?: string) {
  if (!value) return null
  return new Date(value + 'T00:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
}

export default function CampaignWorkflow() {
  const { id = '' } = useParams()
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const [learningsOpen, setLearningsOpen] = useState(false)

  const { data: campaign, isLoading, isError } = useQuery<Campaign>({
    queryKey: ['campaign', id],
    queryFn: () => getRecord<Campaign>('marketing_campaigns', id),
    enabled: !!id,
  })

  const requested = STEPS.findIndex((s) => s.key === params.get('step'))
  const current = requested >= 0 ? requested : 0
  const step = STEPS[current]
  const goTo = (index: number) => setParams({ step: STEPS[index].key }, { replace: true })

  if (isLoading) return <div className="py-20 text-center text-sm text-muted-foreground">Loading…</div>
  if (isError || !campaign) {
    return (
      <div role="alert" className="surface py-16 text-center text-sm text-destructive">
        Unable to load this campaign.
      </div>
    )
  }

  const nextBuilt = current + 1 < STEPS.length && BUILT_STEPS.has(STEPS[current + 1].key)

  return (
    <div>
      <button
        onClick={() => navigate('/campaigns')}
        className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground mb-3 transition-colors"
      >
        <ArrowLeft size={13} /> All campaigns
      </button>

      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold">{campaign.name}</h1>
          <p className="text-sm text-muted-foreground mt-0.5">Campaign workflow — step {current + 1} of {STEPS.length}</p>
        </div>
        <button
          onClick={() => setLearningsOpen(true)}
          className="button-secondary flex items-center gap-2 rounded-md px-3 py-2 text-xs font-medium shrink-0"
        >
          <GraduationCap size={14} /> Capture learnings
        </button>
      </div>
      {learningsOpen && (
        <LearningsModal
          subject="campaign"
          placeholder="e.g. LinkedIn posts about the retail kiosk brought 6 consultation requests; Instagram reels got views but no leads; X was not worth the effort…"
          draftLearnings={(outcome) => draftCampaignLearnings(String(campaign.id), outcome)}
          saveLearnings={(entries) => saveCampaignLearnings(String(campaign.id), entries)}
          onClose={() => setLearningsOpen(false)}
        />
      )}

      <div className="mt-6 grid gap-6 md:grid-cols-[240px_minmax(0,1fr)]">
        <ol className="surface p-3 space-y-1 self-start">
          {STEPS.map((s, i) => {
            const built = BUILT_STEPS.has(s.key)
            const done = i < current
            const active = i === current
            return (
              <li key={s.key}>
                <button
                  disabled={!built}
                  onClick={() => goTo(i)}
                  className={`w-full flex items-start gap-3 rounded-md px-3 py-2.5 text-left transition-colors ${
                    active ? 'bg-muted' : built ? 'hover:bg-muted/50' : 'opacity-50 cursor-not-allowed'
                  }`}
                >
                  <span
                    className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold ${
                      done ? 'bg-primary text-primary-foreground' : active ? 'border border-primary text-primary' : 'border border-border text-muted-foreground'
                    }`}
                  >
                    {done ? <Check size={11} /> : built ? i + 1 : <Lock size={10} />}
                  </span>
                  <span className="min-w-0">
                    <span className="block text-sm font-medium">{s.label}</span>
                    {!built && <span className="block text-[11px] text-muted-foreground">Coming soon</span>}
                  </span>
                </button>
              </li>
            )
          })}
        </ol>

        <section className="surface p-6">
          <h2 className="text-lg font-semibold">{step.label}</h2>
          <p className="text-sm text-muted-foreground mt-0.5 mb-5">{step.summary}</p>

          {step.key === 'brief' && <BriefStep campaign={campaign} />}
          {step.key === 'suggestions' && <SuggestionsStep campaign={campaign} />}
          {step.key === 'channels' && <CampaignChannelsStep campaign={campaign} onGoToSuggestions={() => goTo(1)} />}
          {step.key === 'calendar' && <CampaignCalendarStep campaign={campaign} onGoToChannels={() => goTo(2)} />}
          {(step.key === 'content' || step.key === 'approval' || step.key === 'publish') && (
            <CampaignPostsStage campaign={campaign} stage={step.key} onGoToCalendar={() => goTo(3)} />
          )}

          <div className="flex items-center justify-between mt-8 pt-4 border-t border-border">
            <button
              disabled={current === 0}
              onClick={() => goTo(current - 1)}
              className="px-4 py-2 text-sm font-medium rounded-md border border-border text-muted-foreground hover:bg-muted transition-colors disabled:opacity-40"
            >
              Back
            </button>
            {nextBuilt ? (
              <button onClick={() => goTo(current + 1)} className="button-primary flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-md">
                Continue <ArrowRight size={14} />
              </button>
            ) : current === STEPS.length - 1 ? (
              <Link to={`/calendar?campaign=${campaign.id}`} className="button-secondary rounded-md px-4 py-2 text-sm font-medium">
                Open the calendar
              </Link>
            ) : (
              <span className="text-xs text-muted-foreground">Next step is not built yet</span>
            )}
          </div>
        </section>
      </div>
    </div>
  )
}

function BriefStep({ campaign }: { campaign: Campaign }) {
  const start = formatDate(campaign.start_date)
  const end = formatDate(campaign.end_date)
  const rows: [string, string | undefined][] = [
    ['Description', campaign.description],
    ['Objective', campaign.objective],
    ['Purpose', campaign.purpose],
    ['Expected outputs / KPIs', campaign.expected_outputs],
  ]
  return (
    <div className="space-y-5">
      <div className="flex items-center gap-2 text-sm">
        <CalendarRange size={14} className="text-muted-foreground" />
        {start || end ? `${start ?? '?'} — ${end ?? 'ongoing'}` : 'No dates set'}
      </div>
      <div className="grid gap-x-8 gap-y-5 lg:grid-cols-2">
      {rows.map(([label, value]) => (
        <div key={label}>
          <div className="text-xs text-muted-foreground mb-0.5">{label}</div>
          <div className="text-sm whitespace-pre-wrap">{value || <span className="text-muted-foreground">Not provided</span>}</div>
        </div>
      ))}
      </div>
    </div>
  )
}

const PLATFORM_LABEL: Record<string, string> = { linkedin: 'LinkedIn', facebook: 'Facebook', instagram: 'Instagram', x: 'X' }

function SuggestionsStep({ campaign }: { campaign: Campaign }) {
  const qc = useQueryClient()
  const [feedback, setFeedback] = useState('')
  const suggestions = campaign.workflow?.suggestions

  const mutation = useMutation({
    mutationFn: () => suggestCampaignPlan(String(campaign.id), feedback.trim()),
    // The server saves the suggestions on the campaign; refetch so a reload shows them too.
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['campaign', String(campaign.id)] }); setFeedback('') },
  })

  const errorMessage = mutation.isError
    ? (isAxiosError(mutation.error) && mutation.error.response?.data?.message) || 'Could not generate suggestions.'
    : null

  return (
    <div className="space-y-5">
      {!suggestions && (
        <button
          onClick={() => mutation.mutate()}
          disabled={mutation.isPending}
          className="button-primary flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-md disabled:opacity-50"
        >
          <Sparkles size={14} /> {mutation.isPending ? 'Generating…' : 'Generate suggestions'}
        </button>
      )}
      <AIProgress active={mutation.isPending} stages={SUGGESTION_STAGES} />

      {errorMessage && <div role="alert" className="text-sm text-destructive">{errorMessage}</div>}

      {suggestions && (
        <>
          <p className="text-sm leading-relaxed">{suggestions.summary}</p>

          <Block title="Suggested campaign timeline">
            <ol className="grid gap-3 2xl:grid-cols-2">
              {suggestions.timeline.map((phase, i) => (
                <li key={`${phase.period}-${phase.title}`} className="flex gap-4 rounded-md border border-border p-4">
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-primary text-sm font-semibold text-primary">{i + 1}</div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold">{phase.period} — {phase.title}</span>
                      <span className="text-[11px] px-2 py-0.5 rounded-full bg-muted text-muted-foreground capitalize">{phase.stage}</span>
                    </div>
                    <p className="mt-1 text-sm text-muted-foreground">{phase.description}</p>
                    <dl className="mt-3 grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
                      <div><dt className="text-xs text-muted-foreground">Audience</dt><dd>{phase.audience}</dd></div>
                      <div><dt className="text-xs text-muted-foreground">Goal</dt><dd>{phase.goal}</dd></div>
                    </dl>
                    <div className="mt-3 flex flex-wrap gap-1">
                      {phase.platforms.map((p) => <span key={p} className="text-[11px] px-2 py-0.5 rounded-full border border-border">{PLATFORM_LABEL[p] ?? p}</span>)}
                    </div>
                  </div>
                </li>
              ))}
            </ol>
          </Block>

          <Block title="Sharper objective">{suggestions.refined_objective}</Block>

          <div className="grid gap-5 lg:grid-cols-2">
          <Block title="Audiences">
            <ul className="space-y-2">
              {suggestions.audiences.map((a) => (
                <li key={a.name}><span className="font-medium">{a.name}</span> — {a.description}</li>
              ))}
            </ul>
          </Block>

          <Block title="Content themes">
            <ul className="space-y-2">
              {suggestions.themes.map((t) => (
                <li key={t.title}><span className="font-medium">{t.title}</span> — {t.description}</li>
              ))}
            </ul>
          </Block>

          </div>

          <Block title="Platforms">
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              {suggestions.platforms.map((p) => (
                <div key={p.platform} className="rounded-md border border-border p-3">
                  <div className="font-medium">{PLATFORM_LABEL[p.platform]}</div>
                  <div className="text-xs text-muted-foreground mt-0.5">{p.audience}</div>
                  <p className="mt-2 text-sm">{p.angle}</p>
                  <div className="mt-2 flex flex-wrap gap-1">
                    {p.formats.map((f) => <span key={f} className="text-[11px] px-2 py-0.5 rounded-full bg-muted text-muted-foreground">{f}</span>)}
                  </div>
                </div>
              ))}
            </div>
          </Block>

          <Block title="Cadence">{suggestions.cadence}</Block>
          <Block title="KPIs">
            <ul className="list-disc pl-4 space-y-1">{suggestions.kpis.map((k) => <li key={k}>{k}</li>)}</ul>
          </Block>

          <div className="pt-2 border-t border-border">
            <label className="block text-xs font-medium text-muted-foreground mb-1">Want changes? Tell Claude what to adjust</label>
            <div className="flex gap-2">
              <input
                value={feedback}
                onChange={(e) => setFeedback(e.target.value)}
                placeholder="e.g. drop Facebook and focus more on case studies"
                className="flex-1 rounded-md border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-primary"
              />
              <button
                onClick={() => mutation.mutate()}
                disabled={mutation.isPending}
                className="button-secondary flex items-center gap-2 px-3 py-2 text-sm font-medium rounded-md disabled:opacity-50"
              >
                <RefreshCw size={13} className={mutation.isPending ? 'animate-spin' : ''} />
                {feedback.trim() ? 'Revise' : 'Regenerate'}
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  )
}

function Block({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="text-xs text-muted-foreground mb-1">{title}</div>
      <div className="text-sm">{children}</div>
    </div>
  )
}
