import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { Link, Navigate } from 'react-router-dom'
import {
  Briefcase, Check, Clock, Copy, Inbox, Lock, Mail, MessageCircle, Paperclip, Plus, Send, Sparkles, Users, X,
  type LucideIcon,
} from 'lucide-react'
import clsx from 'clsx'
import { Avatar, ButtonAnchor, ButtonLink, FilterChips, IconBlob, Segmented } from '../../components/ui'
import { whatsappLink, whatsappMessage } from '../../constants/plans'
import { TONES, type Tone } from '../../lib/tones'
import { useAuthStore } from '../../store/auth'
import { FAQ, INTRO, STEPS, type Step } from './content'

const WRAP = 'mx-auto w-full max-w-[1600px] px-5 md:px-10 xl:px-16'
const H2 = 'font-display text-[clamp(30px,3.4vw,54px)] font-semibold leading-[1.1] tracking-[-0.01em] text-balance'
const LEAD = 'text-base leading-relaxed text-muted-foreground md:text-[clamp(16px,1.25vw,21px)]'
const after = (ms: number) => ({ '--reveal-delay': `${ms}ms` }) as CSSProperties
const NEW_TAB = { target: '_blank', rel: 'noopener noreferrer' } as const
const START = whatsappLink('start')

type PersonaId = 'switching' | 'laid-off' | 'fresher' | 'returning'

interface Persona {
  id: PersonaId
  label: string
  pitch: string
  sender: string
  subject: string
  body: string[]
}

const PERSONAS: Persona[] = [
  {
    id: 'switching',
    label: 'Switching jobs',
    pitch: 'Switching jobs? Reach recruiters directly, with no “open to work” badge on your profile and no job portal in between.',
    sender: 'Aarav',
    subject: "Backend developer, 4 years' experience, interested in {company}",
    body: [
      'Hi {name},',
      "I'm a backend developer with four years in fintech, and I'm looking for my next role. I'd love to be considered for engineering openings at {company}.",
      'My CV is attached. Happy to talk whenever suits you.',
    ],
  },
  {
    id: 'laid-off',
    label: 'Laid off',
    pitch: 'Laid off? Get your CV in front of recruiters in one sitting, not after a week of copy and paste.',
    sender: 'Meera',
    subject: 'Product designer, available to join {company} right away',
    body: [
      'Hi {name},',
      "My role was part of a recent layoff, so I can start immediately. I've spent five years designing mobile apps and would love to hear about design openings at {company}.",
      'My CV is attached. Thank you for your time.',
    ],
  },
  {
    id: 'fresher',
    label: 'A fresher',
    pitch: 'No referrals yet? As a fresher you can email recruiters directly, with a proper message that has their name on it.',
    sender: 'Kabir',
    subject: 'B.Tech graduate looking for a first role at {company}',
    body: [
      'Hi {name},',
      "I've just finished my B.Tech in computer science and I'm looking for an entry-level role or internship. I'd be glad to start at {company} and learn fast.",
      'My CV is attached. Thank you for reading.',
    ],
  },
  {
    id: 'returning',
    label: 'Back from a break',
    pitch: "Back after a career break? Tell recruiters you're ready to return to work, in your own words.",
    sender: 'Fatima',
    subject: 'Marketing manager returning to work, interested in {company}',
    body: [
      'Hi {name},',
      "After a two-year career break I'm ready to return to full-time work. I have six years in brand marketing and would love to hear about openings at {company}.",
      'My CV is attached. I look forward to hearing from you.',
    ],
  },
]

interface SampleHr {
  first: string
  full: string
  role: string
  company: string
  tone: Tone
}

const SAMPLE_HRS: SampleHr[] = [
  { first: 'Ananya', full: 'Ananya Iyer', role: 'Talent acquisition', company: 'Northwind Labs', tone: 'peach' },
  { first: 'Rohit', full: 'Rohit Mehra', role: 'Hiring manager', company: 'Bluepeak Finance', tone: 'sky' },
  { first: 'Sneha', full: 'Sneha Kulkarni', role: 'Recruiter', company: 'Kestrel Health', tone: 'mint' },
]

const VIEWS = [-1, ...SAMPLE_HRS.map((_, index) => index)]

const USUAL_WAY = [
  'Open a new email for every recruiter and paste the same message again.',
  'Fix the name and company each time. Miss one and Rohit gets “Dear Ananya”.',
  'Or put everyone in BCC, and it reads like a mass mail.',
  "Lose track of who you've already written to.",
]

const KONEX_WAY = [
  'Add your recruiters once, or import them from a spreadsheet.',
  "Write one email. Konex puts in each person's name and company for you.",
  'Every recruiter gets their own email from your Gmail, with your CV attached.',
  'See who got it. Pause, carry on, or retry the ones that failed.',
]

const SAFETY: Array<{ icon: LucideIcon; tone: Tone; title: string; body: string }> = [
  {
    icon: Mail,
    tone: 'mint',
    title: 'From your own address',
    body: 'Recruiters see your name and your email, not a mailing service. Replies land in your inbox.',
  },
  {
    icon: Lock,
    tone: 'sky',
    title: "Konex can't read your inbox",
    body: 'It asks Google for two things only: permission to send email as you, and your email address.',
  },
  {
    icon: Users,
    tone: 'peach',
    title: 'One person per email',
    body: 'No long CC or BCC lists. Each recruiter gets an email with their own name on it.',
  },
  {
    icon: Clock,
    tone: 'butter',
    title: 'A few at a time',
    body: 'Konex sends in small batches with a pause in between, and you can stop whenever you like.',
  },
]

function Eyebrow({
  className, delay = 0, instant = false, children,
}: { className: string; delay?: number; instant?: boolean; children: ReactNode }) {
  return (
    <span
      data-reveal={instant ? undefined : 'up'}
      style={after(delay)}
      className={clsx('inline-flex items-center gap-2 self-start rounded-full px-3.5 py-2 text-[13px] font-extrabold', instant && 'intro', className)}
    >
      {children}
    </span>
  )
}

function Logo({ size }: { size: number }) {
  return (
    <img
      src="/konex-logo.png"
      alt=""
      width={size}
      height={size}
      style={{ width: size, height: size }}
      className="shrink-0 drop-shadow-[0_6px_10px_rgba(30,42,59,0.22)]"
    />
  )
}

function fillIn(text: string, hr: SampleHr | null): ReactNode[] {
  return text.split(/(\{name\}|\{company\})/).map((part, index) => {
    if (part !== '{name}' && part !== '{company}') return part
    if (!hr) {
      return (
        <span key={index} className="whitespace-nowrap rounded-[8px] bg-tone-butter px-1.5 py-px font-extrabold text-tone-butter-ink">
          {part}
        </span>
      )
    }
    return (
      <mark key={index} className="whitespace-nowrap rounded-[8px] bg-tone-mint px-1.5 py-px font-extrabold text-tone-mint-ink">
        {part === '{name}' ? hr.first : hr.company}
      </mark>
    )
  })
}

function Header() {
  const [scrolled, setScrolled] = useState(false)
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8)
    onScroll()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])

  return (
    <header
      className={clsx(
        'sticky top-0 z-40 transition-[background-color,box-shadow,backdrop-filter] duration-300',
        scrolled ? 'bg-background/80 shadow-clay-sm backdrop-blur-md' : 'bg-transparent',
      )}
    >
      <div className={clsx(WRAP, 'flex items-center gap-3 transition-[padding] duration-300', scrolled ? 'py-3' : 'py-[22px]')}>
        <a href="#top" className="flex items-center gap-3 rounded-[14px] text-foreground focus-ring">
          <Logo size={44} />
          <span className="font-display text-2xl font-semibold">Konex</span>
        </a>
        <nav aria-label="Sections" className="ml-auto hidden gap-1 lg:flex">
          {[['#how', 'How it works'], ['#faq', 'Questions']].map(([href, label]) => (
            <a
              key={href}
              href={href}
              className="rounded-[12px] px-3 py-2.5 text-[15px] font-bold text-muted-foreground transition hover:bg-secondary hover:text-primary focus-ring"
            >
              {label}
            </a>
          ))}
        </nav>
        <ButtonLink to="/login" variant="ghost" className="ml-auto hidden md:inline-flex lg:ml-0">
          Sign in
        </ButtonLink>
        <ButtonAnchor href={START} {...NEW_TAB} icon={MessageCircle} className="ml-auto md:ml-0">
          Get started
        </ButtonAnchor>
      </div>
    </header>
  )
}

function EmailPreview({ persona }: { persona: Persona }) {
  const [view, setView] = useState(-1)
  const [auto, setAuto] = useState(true)

  useEffect(() => {
    if (!auto || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return
    const timer = window.setInterval(() => setView((current) => ((current + 2) % VIEWS.length) - 1), 3200)
    return () => window.clearInterval(timer)
  }, [auto])

  const pick = (next: number) => {
    setAuto(false)
    setView(next)
  }
  const from = `${persona.sender.toLowerCase()}@gmail.com`

  return (
    <div className="relative pb-9 pr-3 pt-4 md:pb-10 md:pr-5">
      <span aria-hidden="true" data-reveal="pop" style={after(500)} className="float-a absolute -left-3 -top-1 h-12 w-12 rounded-full bg-accent shadow-blob md:-left-5 md:h-16 md:w-16" />
      <span aria-hidden="true" data-reveal="pop" style={after(640)} className="float-b absolute -top-3 right-[22%] h-7 w-20 rounded-full bg-tone-mint shadow-blob md:h-[34px] md:w-24" />
      <span aria-hidden="true" data-reveal="pop" style={after(780)} className="float-c absolute bottom-1 left-[6%] h-9 w-9 rotate-[16deg] rounded-[12px] bg-tone-butter-strong shadow-blob md:h-11 md:w-11" />

      <div style={after(160)} className="intro relative flex flex-col overflow-hidden rounded-[26px] bg-card shadow-shot md:rounded-[30px]">
        <div
          role="tablist"
          aria-label="Show the email as"
          className="flex gap-1.5 overflow-x-auto border-b border-border bg-secondary p-2.5 [scrollbar-width:none] md:p-3 [&::-webkit-scrollbar]:hidden"
        >
          <button
            type="button"
            role="tab"
            aria-selected={view === -1}
            onClick={() => pick(-1)}
            className={clsx(
              'flex h-11 shrink-0 items-center gap-2 rounded-[14px] px-3 text-[13px] transition focus-ring',
              view === -1 ? 'bg-card font-extrabold text-foreground shadow-clay-sm' : 'font-bold text-muted-foreground hover:text-foreground',
            )}
          >
            <Sparkles size={16} strokeWidth={2.4} aria-hidden="true" className="text-tone-butter-ink" />
            Your draft
          </button>
          {SAMPLE_HRS.map((hr, index) => (
            <button
              key={hr.first}
              type="button"
              role="tab"
              aria-selected={view === index}
              aria-label={`${hr.first}'s copy`}
              onClick={() => pick(index)}
              className={clsx(
                'flex h-11 shrink-0 items-center gap-2 rounded-[14px] px-1.5 text-[13px] transition focus-ring sm:pr-3',
                view === index ? 'bg-card font-extrabold text-foreground shadow-clay-sm' : 'font-bold text-muted-foreground hover:text-foreground',
              )}
            >
              <Avatar name={hr.full} size={32} tone={hr.tone} />
              <span className="hidden sm:inline">{hr.first}</span>
            </button>
          ))}
        </div>

        <div className="grid">
          {VIEWS.map((index) => {
            const hr = index >= 0 ? SAMPLE_HRS[index] : null
            const active = index === view
            return (
              <div
                key={index}
                aria-hidden={!active}
                className={clsx(
                  'flex flex-col gap-4 p-5 transition-opacity duration-300 [grid-area:1/1] md:p-6',
                  active ? 'opacity-100' : 'invisible opacity-0',
                )}
              >
                <dl className="grid grid-cols-[3rem_minmax(0,1fr)] gap-y-1.5 text-[13px]">
                  <dt className="font-bold text-muted-foreground">From</dt>
                  <dd className="truncate font-bold">{from}</dd>
                  <dt className="font-bold text-muted-foreground">To</dt>
                  <dd className="truncate font-bold">
                    {hr ? (
                      <>
                        {hr.full} <span className="font-semibold text-muted-foreground">· {hr.role}, {hr.company}</span>
                      </>
                    ) : (
                      'Every recruiter on your list'
                    )}
                  </dd>
                </dl>
                <p className="font-display text-[18px] font-semibold leading-snug md:text-[20px]">{fillIn(persona.subject, hr)}</p>
                <div className="flex flex-col gap-2.5 text-[14px] leading-relaxed md:text-[15px]">
                  {persona.body.map((line) => (
                    <p key={line}>{fillIn(line, hr)}</p>
                  ))}
                  <p>{persona.sender}</p>
                </div>
                <span className="inline-flex items-center gap-2 self-start rounded-[14px] bg-muted px-3 py-2 text-[13px] font-bold shadow-well">
                  <Paperclip size={15} strokeWidth={2.4} aria-hidden="true" className="text-muted-foreground" />
                  {persona.sender}_CV.pdf
                </span>
                <p
                  className={clsx(
                    'mt-auto flex items-start gap-2 rounded-[14px] px-3 py-2.5 text-[13px] font-bold',
                    hr ? 'bg-tone-mint text-tone-mint-ink' : 'bg-tone-butter text-tone-butter-ink',
                  )}
                >
                  {hr ? (
                    <>
                      <Check size={16} strokeWidth={2.8} aria-hidden="true" className="mt-px shrink-0" />
                      {hr.first}&rsquo;s own copy, sent from your Gmail.
                    </>
                  ) : (
                    <>
                      <Sparkles size={16} strokeWidth={2.4} aria-hidden="true" className="mt-px shrink-0" />
                      You write this once. Konex fills in the highlighted parts for each person.
                    </>
                  )}
                </p>
              </div>
            )
          })}
        </div>
      </div>

      <span
        data-reveal="pop"
        style={after(900)}
        className="float-b absolute bottom-0 right-0 z-10 flex items-center gap-2 rounded-full bg-card py-1.5 pl-1.5 pr-3.5 text-[13px] font-extrabold shadow-clay-sm"
      >
        <span className="flex h-7 w-7 items-center justify-center rounded-full bg-tone-sky-strong text-white shadow-blob">
          <Inbox size={15} strokeWidth={2.6} aria-hidden="true" />
        </span>
        Replies come to your inbox
      </span>
    </div>
  )
}

function Hero() {
  const [personaId, setPersonaId] = useState<PersonaId>('switching')
  const persona = PERSONAS.find((item) => item.id === personaId) ?? PERSONAS[0]

  return (
    <section
      id="top"
      aria-labelledby="hero-title"
      className={clsx(
        WRAP,
        'grid grid-cols-1 gap-10 pb-16 pt-6 md:pb-24 md:pt-10 xl:pb-28',
        'lg:grid-cols-[minmax(0,1fr)_minmax(0,0.95fr)] lg:items-center lg:gap-14 xl:gap-20',
      )}
    >
      <div className="flex min-w-0 flex-col gap-5 md:gap-6">
        <Eyebrow instant className="bg-tone-peach text-tone-peach-ink shadow-tile">
          <Briefcase size={16} strokeWidth={2.4} aria-hidden="true" />
          For job seekers
        </Eyebrow>
        <h1 id="hero-title" style={after(90)} className="intro font-display text-[clamp(42px,5.2vw,88px)] font-semibold leading-[1.03] tracking-[-0.02em]">
          Still reaching recruiters{' '}
          <span className="relative inline-block whitespace-nowrap text-primary">
            manually?
            <svg aria-hidden="true" viewBox="0 0 300 24" preserveAspectRatio="none" className="absolute -bottom-[0.06em] left-0 h-[0.2em] w-[92%] overflow-visible text-accent">
              <path
                d="M4 17C64 7 126 4 186 8s88 8 110 3"
                pathLength={1}
                fill="none"
                stroke="currentColor"
                strokeWidth={7}
                strokeLinecap="round"
                vectorEffect="non-scaling-stroke"
                className="draw-in"
              />
            </svg>
          </span>
        </h1>
        <p style={after(180)} className={clsx(LEAD, 'intro max-w-[600px]')}>
          {INTRO.join(' ')}
        </p>
        <div style={after(270)} className="intro flex flex-col gap-3.5">
          <div className="grid grid-cols-1 gap-3 sm:flex sm:flex-wrap">
            <ButtonAnchor href={START} {...NEW_TAB} size="lg" icon={MessageCircle} className="md:h-[58px] md:px-7 md:text-[17px]">
              Get started on WhatsApp
            </ButtonAnchor>
            <ButtonAnchor href="#how" variant="secondary" size="lg" className="md:h-[58px] md:px-7 md:text-[17px]">
              See how it works
            </ButtonAnchor>
          </div>
          <p className="text-sm text-muted-foreground">
            Sends from your own Gmail. Already on Konex?{' '}
            <Link to="/login" className="rounded-[6px] font-extrabold text-primary focus-ring">
              Sign in
            </Link>
          </p>
        </div>
      </div>

      <div className="flex min-w-0 flex-col gap-4">
        <div style={after(120)} className="intro flex flex-col gap-2.5">
          <p className="text-[15px] font-extrabold">I&rsquo;m&hellip;</p>
          <FilterChips
            label="What describes you"
            options={PERSONAS.map((item) => ({ value: item.id, label: item.label }))}
            value={personaId}
            onChange={setPersonaId}
          />
          <div className="grid max-w-[560px]">
            {PERSONAS.map((item) => (
              <p
                key={item.id}
                aria-hidden={item.id !== persona.id}
                className={clsx(
                  'text-[15px] leading-relaxed text-muted-foreground transition-opacity duration-300 [grid-area:1/1]',
                  item.id === persona.id ? 'opacity-100' : 'invisible opacity-0',
                )}
              >
                {item.pitch}
              </p>
            ))}
          </div>
        </div>
        <EmailPreview persona={persona} />
      </div>
    </section>
  )
}

function CompareCard({ konex, shown }: { konex: boolean; shown: boolean }) {
  const items = konex ? KONEX_WAY : USUAL_WAY
  const Icon = konex ? Check : X
  const Badge = konex ? Send : Copy
  const ink = konex ? 'text-tone-mint-ink' : 'text-tone-rose-ink'
  return (
    <div
      data-reveal={konex ? 'right' : 'left'}
      style={after(konex ? 140 : 0)}
      className={clsx(
        'relative flex-col gap-6 overflow-hidden rounded-[32px] p-6 shadow-tile md:flex md:p-8',
        shown ? 'flex' : 'hidden',
        konex ? 'bg-tone-mint' : 'bg-tone-rose',
      )}
    >
      <span aria-hidden="true" className="absolute -right-12 -top-12 h-40 w-40 rounded-full bg-white/30" />
      <div className="relative flex items-center justify-between gap-4">
        <div className="flex flex-col gap-1">
          <span className={clsx('text-[13px] font-extrabold', ink)}>{konex ? 'With Konex' : 'The usual way'}</span>
          <h3 className="font-display text-[22px] font-semibold leading-snug md:text-[26px]">
            {konex ? 'You write one email' : 'You write every email by hand'}
          </h3>
        </div>
        <span
          aria-hidden="true"
          className={clsx(
            'flex h-16 w-16 shrink-0 items-center justify-center rounded-[20px] shadow-blob md:h-20 md:w-20 md:rounded-[24px]',
            konex ? 'bg-tone-mint-strong text-white' : 'bg-tone-rose-strong text-foreground',
          )}
        >
          <Badge size={32} strokeWidth={2.2} />
        </span>
      </div>
      <ul className="relative flex flex-col gap-3.5">
        {items.map((item) => (
          <li key={item} className="flex items-start gap-3 text-[15px] leading-relaxed md:text-base">
            <span
              className={clsx(
                'mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-[10px]',
                konex ? 'bg-tone-mint-strong text-white shadow-blob' : 'bg-white/70 text-tone-rose-ink',
              )}
            >
              <Icon size={16} strokeWidth={2.8} aria-hidden="true" />
            </span>
            <span className={ink}>{item}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

function Compare() {
  const [side, setSide] = useState<'usual' | 'konex'>('usual')
  return (
    <section id="why" aria-labelledby="why-title" className="scroll-mt-20 bg-secondary py-16 md:py-24 xl:py-28">
      <div className={clsx(WRAP, 'flex flex-col gap-8 md:gap-12')}>
        <div className="flex max-w-[820px] flex-col gap-3.5">
          <Eyebrow className="bg-tone-rose text-tone-rose-ink shadow-tile">Why Konex</Eyebrow>
          <h2 id="why-title" data-reveal="up" style={after(80)} className={H2}>
            Stop copy-pasting the same email to every recruiter.
          </h2>
          <p data-reveal="up" style={after(160)} className={LEAD}>
            Applying by email usually means pasting the same message again and again and fixing the name each time. Konex
            automates it in a few clicks.
          </p>
        </div>
        <div className="flex flex-col gap-5">
          <Segmented
            label="Compare"
            className="md:hidden"
            options={[
              { value: 'usual', label: 'The usual way' },
              { value: 'konex', label: 'With Konex' },
            ]}
            value={side}
            onChange={setSide}
          />
          <div className="grid grid-cols-1 gap-5 md:grid-cols-2 md:gap-6">
            <CompareCard konex={false} shown={side === 'usual'} />
            <CompareCard konex shown={side === 'konex'} />
          </div>
        </div>
      </div>
    </section>
  )
}

function ChatVisual({ className }: { className?: string }) {
  return (
    <div aria-hidden="true" className={clsx('flex flex-col justify-center gap-2.5 bg-tone-pistachio p-4', className)}>
      <span className="flex items-center gap-2 self-start rounded-full bg-white/70 py-1 pl-1 pr-3 text-[12px] font-extrabold text-tone-pistachio-ink">
        <img src="/konex-logo.png" alt="" width={24} height={24} className="h-6 w-6" />
        Konex on WhatsApp
      </span>
      <span className="max-w-[90%] self-end rounded-[18px] rounded-br-[6px] bg-card px-3.5 py-2.5 text-[13px] font-semibold leading-snug shadow-clay-sm">
        {whatsappMessage('start')}
      </span>
    </div>
  )
}

function StepVisual({ step, className }: { step: Step; className: string }) {
  if (!step.image) return <ChatVisual className={className} />
  return <img src={step.image.src} alt={step.image.alt} width={560} height={360} loading="lazy" className={clsx('block w-full object-cover object-left-top', className)} />
}

function HowItWorks() {
  return (
    <section id="how" aria-labelledby="how-title" className={clsx(WRAP, 'flex scroll-mt-20 flex-col gap-8 py-16 md:gap-12 md:py-24 xl:py-28')}>
      <div className="flex max-w-[820px] flex-col gap-3.5">
        <Eyebrow className="bg-tone-pistachio text-tone-pistachio-ink shadow-tile">How it works</Eyebrow>
        <h2 id="how-title" data-reveal="up" style={after(80)} className={H2}>
          How to email recruiters with Konex in four steps
        </h2>
      </div>

      <ol className="hidden gap-[22px] md:grid md:grid-cols-2 xl:grid-cols-4">
        {STEPS.map((step, index) => (
          <li key={step.title} data-reveal="up" style={after(index * 110)} className="flex flex-col overflow-hidden rounded-[28px] bg-card shadow-clay hover:-translate-y-1.5">
            <div className="flex flex-1 flex-col gap-2.5 px-6 pb-[18px] pt-6">
              <span className="flex h-10 w-10 items-center justify-center rounded-[14px] bg-accent font-display text-xl font-semibold text-accent-foreground shadow-blob">
                {index + 1}
              </span>
              <h3 className="font-display text-[21px] font-semibold">{step.title}</h3>
              <p className="text-[15px] leading-relaxed text-muted-foreground">{fillIn(step.body, null)}</p>
            </div>
            <div className="mx-[18px] mb-[18px] h-[190px] overflow-hidden rounded-[18px] bg-card shadow-clay-sm">
              <StepVisual step={step} className="h-full" />
            </div>
          </li>
        ))}
      </ol>

      <ol className="flex flex-col gap-7 md:hidden">
        {STEPS.map((step, index) => (
          <li key={step.title} className="relative grid grid-cols-[48px_minmax(0,1fr)] gap-x-3.5">
            {index < STEPS.length - 1 && (
              <span aria-hidden="true" data-reveal="draw" style={after(350)} className="absolute bottom-[-28px] left-6 top-14 -translate-x-1/2 border-l-[3px] border-dashed border-primary/30" />
            )}
            <span data-reveal="pop" className="relative z-10 flex h-12 w-12 items-center justify-center rounded-[16px] bg-accent font-display text-[22px] font-semibold text-accent-foreground shadow-blob">
              {index + 1}
            </span>
            <div data-reveal="left" style={after(120)} className={clsx('flex flex-col gap-2 rounded-[26px] p-4 pb-5 shadow-tile', TONES[step.tone].tile)}>
              <h3 className="font-display text-[21px] font-semibold">{step.title}</h3>
              <p className={clsx('text-[15px] leading-relaxed', TONES[step.tone].ink)}>{fillIn(step.body, null)}</p>
              <div className={clsx('mt-2 overflow-hidden rounded-tile bg-card shadow-clay', index % 2 ? 'rotate-[1.2deg]' : '-rotate-[1.2deg]')}>
                <StepVisual step={step} className="h-40" />
              </div>
            </div>
          </li>
        ))}
      </ol>
    </section>
  )
}

function Safety() {
  return (
    <section aria-labelledby="safety-title" className="bg-secondary py-16 md:py-24 xl:py-28">
      <div className={clsx(WRAP, 'flex flex-col gap-8 md:gap-12')}>
        <div className="flex max-w-[820px] flex-col gap-3.5">
          <Eyebrow className="bg-tone-mint text-tone-mint-ink shadow-tile">Safe for your Gmail</Eyebrow>
          <h2 id="safety-title" data-reveal="up" style={after(80)} className={H2}>
            Is it safe to email recruiters through Konex?
          </h2>
          <p data-reveal="up" style={after(160)} className={LEAD}>
            Yes. Every email goes out from your own Gmail to one person at a time, and Konex can&rsquo;t read your inbox. It
            sends the way you would by hand, just without the copy and paste.
          </p>
        </div>
        <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 md:gap-[22px] xl:grid-cols-4">
          {SAFETY.map((item, index) => (
            <li key={item.title} data-reveal="up" style={after((index % 4) * 90)} className="flex flex-col gap-3 rounded-[26px] bg-card p-6 shadow-clay-sm">
              <IconBlob icon={item.icon} tone={item.tone} size="lg" />
              <h3 className="font-display text-[20px] font-semibold leading-snug">{item.title}</h3>
              <p className="text-[15px] leading-relaxed text-muted-foreground">{item.body}</p>
            </li>
          ))}
        </ul>
      </div>
    </section>
  )
}

function Faq() {
  return (
    <section
      id="faq"
      aria-labelledby="faq-title"
      className={clsx(WRAP, 'flex scroll-mt-28 flex-col gap-8 py-16 md:flex-row md:gap-10 md:py-24')}
    >
      <div className="flex flex-col gap-3.5 md:flex-[1_1_300px]">
        <Eyebrow className="bg-tone-sky text-tone-sky-ink shadow-tile">Questions</Eyebrow>
        <h2 id="faq-title" data-reveal="up" style={after(80)} className={H2}>
          Questions job seekers ask about Konex
        </h2>
        <p data-reveal="up" style={after(160)} className={LEAD}>
          Something else on your mind?{' '}
          <a href={whatsappLink('question')} {...NEW_TAB} className="rounded-[6px] font-extrabold text-primary focus-ring">
            Ask us on WhatsApp
          </a>
          .
        </p>
      </div>
      <div className="flex flex-col gap-3.5 md:flex-[2_1_520px]">
        {FAQ.map((item, index) => (
          <details key={item.q} open={index === 0} data-reveal="up" style={after(index * 60)} className="group rounded-[22px] bg-card px-[22px] py-[18px] shadow-clay-sm">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-3 focus-ring [&::-webkit-details-marker]:hidden">
              <h3 className="text-base font-extrabold">{item.q}</h3>
              <Plus size={18} strokeWidth={2.6} aria-hidden="true" className="shrink-0 text-muted-foreground transition group-open:rotate-45" />
            </summary>
            <p className="mt-2.5 text-[15px] leading-relaxed text-muted-foreground">{fillIn(item.a, null)}</p>
          </details>
        ))}
      </div>
    </section>
  )
}

function ClosingBand() {
  return (
    <section className="pb-12 md:pb-[72px]">
      <div className={WRAP}>
        <div data-reveal="zoom" className="relative flex flex-wrap items-center gap-8 overflow-hidden rounded-[40px] bg-primary p-[clamp(32px,6vw,72px)] text-primary-foreground shadow-blob">
          <span aria-hidden="true" data-reveal="pop" style={after(300)} className="float-b absolute -right-8 -top-8 h-40 w-40 rounded-full bg-tone-mint-strong shadow-blob" />
          <span aria-hidden="true" data-reveal="pop" style={after(450)} className="float-a absolute -bottom-6 right-36 h-[70px] w-[70px] rotate-[14deg] rounded-[22px] bg-accent shadow-blob" />
          <div className="relative flex flex-[1_1_420px] flex-col gap-3.5">
            <h2 className={clsx(H2, 'text-primary-foreground')}>Stop reaching recruiters one by one.</h2>
            <p className="text-lg leading-relaxed text-primary-foreground/90">
              Write one email, and Konex sends a personal copy to every recruiter on your list from your own Gmail. Message us on
              WhatsApp to get started.
            </p>
          </div>
          <ButtonAnchor
            href={START}
            {...NEW_TAB}
            variant="secondary"
            size="lg"
            icon={MessageCircle}
            className="relative h-[60px] rounded-[20px] px-[30px] text-[17px] !text-primary"
          >
            Get started on WhatsApp
          </ButtonAnchor>
        </div>
      </div>
    </section>
  )
}

function Footer() {
  return (
    <footer className={clsx(WRAP, 'flex flex-wrap items-center gap-3.5 pb-10 pt-2 text-sm text-muted-foreground')}>
      <Logo size={28} />
      <span>
        <b className="text-foreground">Konex</b> · Keeper of Network Email Execution
      </span>
      <span className="ml-auto">© {new Date().getFullYear()} Spheo</span>
      <Link to="/privacy" className="rounded-[8px] font-bold hover:text-foreground focus-ring">Privacy</Link>
      <Link to="/terms" className="rounded-[8px] font-bold hover:text-foreground focus-ring">Terms</Link>
      <Link to="/login" className="rounded-[8px] font-extrabold text-primary focus-ring">Sign in</Link>
    </footer>
  )
}

function useScrollReveal() {
  const root = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const nodes = root.current?.querySelectorAll<HTMLElement>('[data-reveal]')
    if (!nodes?.length) return
    if (typeof IntersectionObserver === 'undefined') {
      nodes.forEach((node) => node.setAttribute('data-shown', ''))
      return
    }
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue
          entry.target.setAttribute('data-shown', '')
          observer.unobserve(entry.target)
        }
      },
      { threshold: 0.12, rootMargin: '0px 0px -6% 0px' },
    )
    nodes.forEach((node) => observer.observe(node))
    return () => observer.disconnect()
  }, [])
  return root
}

export default function Landing() {
  const signedIn = useAuthStore((state) => state.isAuthenticated())
  const root = useScrollReveal()
  if (signedIn) return <Navigate to="/overview" replace />

  return (
    <div ref={root} className="min-h-screen overflow-x-clip bg-background text-foreground">
      <Header />
      <main>
        <Hero />
        <Compare />
        <HowItWorks />
        <Safety />
        <Faq />
        <ClosingBand />
      </main>
      <Footer />
    </div>
  )
}
