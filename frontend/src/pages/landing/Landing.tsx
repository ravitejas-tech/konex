import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { Link, Navigate } from 'react-router-dom'
import {
  ArrowRight, Braces, Check, Clock, Forward, Lock, Mail, MailCheck, Pause, Plus, RotateCcw, Send, Users, X, type LucideIcon,
} from 'lucide-react'
import clsx from 'clsx'
import { ButtonLink } from '../../components/ui'
import { useAuthStore } from '../../store/auth'

const WRAP = 'mx-auto w-full max-w-[1600px] px-5 md:px-10 xl:px-16'
const H2 = 'font-display text-[clamp(30px,3.4vw,54px)] font-semibold leading-[1.1] tracking-[-0.01em]'
const after = (ms: number) => ({ '--reveal-delay': `${ms}ms` }) as CSSProperties

const LEAD = 'text-base leading-relaxed text-muted-foreground md:text-[clamp(16px,1.25vw,21px)]'

interface Feature {
  icon: LucideIcon
  title: string
  body: string
  card: string
  blob: string
  ink: string
}

const FEATURES: Feature[] = [
  {
    icon: Mail,
    title: 'Sent from your own Gmail',
    body: "Your emails come from your address, so people see your name, not some mailing service. When they write back, it lands in your inbox.",
    card: 'bg-tone-mint',
    blob: 'bg-tone-mint-strong text-white md:bg-tone-mint md:text-tone-mint-ink',
    ink: 'text-tone-mint-ink',
  },
  {
    icon: Braces,
    title: 'Addressed to each person',
    body: 'Write it once and drop in {name} or {company} where they belong. Everyone gets their own copy with their details filled in.',
    card: 'bg-tone-butter',
    blob: 'bg-tone-butter-strong text-foreground md:bg-tone-butter md:text-tone-butter-ink',
    ink: 'text-tone-butter-ink',
  },
  {
    icon: Send,
    title: 'Goes out at an easy pace',
    body: 'Konex sends a few emails at a time with a short wait in between, which keeps Gmail happy. Stop and pick it up again whenever you want.',
    card: 'bg-tone-sky',
    blob: 'bg-tone-sky-strong text-white md:bg-tone-sky md:text-tone-sky-ink',
    ink: 'text-tone-sky-ink',
  },
  {
    icon: Users,
    title: 'Everyone you know, in one list',
    body: "Add people as you meet them or bring in a spreadsheet. If someone's already on your list, Konex won't add them again.",
    card: 'bg-tone-peach',
    blob: 'bg-tone-peach-strong text-foreground md:bg-tone-peach md:text-tone-peach-ink',
    ink: 'text-tone-peach-ink',
  },
  {
    icon: Forward,
    title: 'Pass people along to your team',
    body: 'Met someone a colleague should know? Send them over with a note. Your teammate looks first and keeps only the ones they don\'t have.',
    card: 'bg-tone-pistachio',
    blob: 'bg-tone-pistachio-strong text-foreground md:bg-tone-pistachio md:text-tone-pistachio-ink',
    ink: 'text-tone-pistachio-ink',
  },
  {
    icon: Lock,
    title: 'Private to you',
    body: 'Your contacts, messages and history are yours alone. Nobody else sees them unless you decide to share.',
    card: 'bg-tone-rose',
    blob: 'bg-tone-rose-strong text-foreground md:bg-tone-rose md:text-tone-rose-ink',
    ink: 'text-tone-rose-ink',
  },
]

const STEPS = [
  {
    title: 'Add the people you know',
    body: 'Type them in as you meet them, or import a spreadsheet with names, emails, phone numbers and companies.',
    image: '/landing/step-contacts.webp',
    alt: 'The Contacts list with names and email addresses',
    card: 'bg-tone-peach',
    ink: 'text-tone-peach-ink',
  },
  {
    title: 'Write what you want to say',
    body: 'Start from a message you saved before or from scratch, and see it exactly the way one person will before anything goes out.',
    image: '/landing/step-preview.webp',
    alt: 'An email previewed for one contact, with their name and company filled in',
    card: 'bg-tone-butter',
    ink: 'text-tone-butter-ink',
  },
  {
    title: 'Send it and see who got it',
    body: "Konex sends your emails a few at a time and shows each one as it goes, so you know who's heard from you.",
    image: '/landing/step-progress.webp',
    alt: 'Campaign progress: 72% sent, with 84 sent, 2 failed and 34 waiting',
    card: 'bg-tone-mint',
    ink: 'text-tone-mint-ink',
  },
]

const PROGRESS_POINTS = [
  { icon: Pause, title: 'Pause and resume', body: 'Stop any time and carry on from the same place.', strong: 'Pause and resume', lead: 'without losing your place in the list.', blob: 'bg-tone-butter-strong text-foreground' },
  { icon: RotateCcw, title: 'Retry just the ones that failed', body: 'Nobody gets the same email twice.', strong: 'Retry just the ones that failed.', lead: 'Nobody gets the same email twice.', blob: 'bg-tone-rose-strong text-foreground' },
  { icon: MailCheck, title: 'Send yourself a test', body: 'See exactly what lands before anyone else does.', strong: 'Send yourself a test', lead: "first, so you see exactly what they'll see.", blob: 'bg-tone-sky-strong text-white' },
]

const FAQ = [
  {
    q: 'Do emails really come from my Gmail?',
    a: "Yes. You connect your Gmail once in Settings, and everything you send goes out from that address. Konex asks Google for two things only: permission to send email as you, and your email address. It can't read your inbox. Replies come back to you like any other email.",
  },
  {
    q: 'How many emails can I send?',
    a: "Gmail's daily limits still apply. Konex sends a few at a time with a wait in between, and you choose both, so you stay well inside them.",
  },
  {
    q: 'Who can see my contacts?',
    a: 'Only you. Someone else gets one of your contacts only if you send it to them and they accept.',
  },
  {
    q: 'Is this for newsletters or marketing?',
    a: "No. It's for writing to people you've actually met or worked with: following up after an event, checking in with an old colleague, asking about work. Each email goes to one person, from you.",
  },
  {
    q: 'How do I get an account?',
    a: 'Someone who already uses Konex adds you in Settings › People and gives you a first password. Sign in and change it.',
  },
  {
    q: 'Can I use it on my phone?',
    a: 'Yes. Konex works in any modern browser, and you can install it to your home screen or dock.',
  },
]

function Eyebrow({ className, delay = 0, children }: { className: string; delay?: number; children: ReactNode }) {
  return (
    <span
      data-reveal="up"
      style={after(delay)}
      className={clsx('inline-flex items-center gap-2 self-start rounded-full px-3.5 py-2 text-[13px] font-extrabold', className)}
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
      <div className={clsx(WRAP, 'flex items-center gap-4 transition-[padding] duration-300', scrolled ? 'py-3' : 'py-[22px]')}>
        <a href="#top" className="flex items-center gap-3 rounded-[14px] text-foreground focus-ring">
          <Logo size={44} />
          <span className="font-display text-2xl font-semibold">Konex</span>
        </a>
        <nav aria-label="Sections" className="ml-auto hidden gap-1 md:flex">
          {[['#features', 'Features'], ['#how', 'How it works'], ['#faq', 'Questions']].map(([href, label]) => (
            <a
              key={href}
              href={href}
              className="rounded-[12px] px-3 py-2.5 text-[15px] font-bold text-muted-foreground transition hover:bg-secondary hover:text-primary focus-ring"
            >
              {label}
            </a>
          ))}
        </nav>
        <ButtonLink to="/login" iconRight={ArrowRight} className="ml-auto md:ml-0">
          Sign in
        </ButtonLink>
      </div>
    </header>
  )
}

function HeroVisual() {
  return (
    <div className="relative pb-10 pr-6 pt-5 md:pb-12 md:pr-7 md:pt-6">
      <span aria-hidden="true" data-reveal="pop" style={after(500)} className="float-a absolute -left-3 -top-1 h-12 w-12 rounded-full bg-accent shadow-blob md:-left-[18px] md:h-16 md:w-16" />
      <span aria-hidden="true" data-reveal="pop" style={after(640)} className="float-b absolute -top-4 right-[30%] h-7 w-20 rounded-full bg-tone-mint shadow-blob md:-top-5 md:h-[34px] md:w-24" />
      <span aria-hidden="true" data-reveal="pop" style={after(780)} className="float-c absolute bottom-0 left-[8%] h-9 w-9 rotate-[16deg] rounded-[12px] bg-tone-butter-strong shadow-blob md:h-11 md:w-11 md:rounded-[14px]" />
      <div data-reveal="zoom" style={after(180)} className="relative overflow-hidden rounded-[18px] bg-card shadow-shot md:rounded-[24px]">
        <div className="flex h-7 items-center gap-1.5 border-b border-border bg-secondary px-3 md:h-[34px] md:gap-[7px] md:px-4" aria-hidden="true">
          <span className="h-2 w-2 rounded-full bg-tone-rose-strong md:h-[11px] md:w-[11px]" />
          <span className="h-2 w-2 rounded-full bg-tone-butter-strong md:h-[11px] md:w-[11px]" />
          <span className="h-2 w-2 rounded-full bg-tone-mint-strong md:h-[11px] md:w-[11px]" />
        </div>
        <img
          src="/landing/overview-desktop.webp"
          alt="Konex overview: emails sent per month, delivery rate, contacts and campaigns"
          width={1440}
          height={900}
          className="block h-auto w-full"
        />
      </div>
      <div data-reveal="right" style={after(420)} className="absolute bottom-0 right-0 w-[31%] min-w-[112px] rounded-[22px] bg-card p-1.5 shadow-shot md:rounded-[30px] md:p-[7px]">
        <img
          src="/landing/campaign-phone.webp"
          alt="A campaign sending on a phone: 72% sent, 84 sent, 2 failed, 34 waiting"
          width={390}
          height={844}
          className="block h-auto w-full rounded-[17px] md:rounded-[24px]"
        />
      </div>
    </div>
  )
}

function Hero() {
  return (
    <section
      id="top"
      className={clsx(
        WRAP,
        'grid gap-8 pb-16 pt-6 md:pb-24 md:pt-10 xl:pb-32 xl:pt-14',
        'lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1fr)] lg:grid-rows-[auto_auto] lg:gap-x-14 lg:gap-y-6 xl:gap-x-20',
      )}
    >
      <div className="flex flex-col gap-5 md:gap-6 lg:self-end">
        <Eyebrow className="bg-tone-mint text-tone-mint-ink shadow-tile">
          <Send size={16} strokeWidth={2.4} aria-hidden="true" />
          Email people from your own Gmail
        </Eyebrow>
        <h1 data-reveal="up" style={after(90)} className="font-display text-[clamp(42px,5vw,92px)] font-semibold leading-[1.03] tracking-[-0.02em]">
          Stay in touch with the people you&rsquo;ve{' '}
          <span className="relative inline-block text-primary">
            met.
            <svg aria-hidden="true" viewBox="0 0 300 24" preserveAspectRatio="none" className="absolute -bottom-[0.06em] left-0 h-[0.2em] w-[94%] overflow-visible text-accent">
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
        <p data-reveal="up" style={after(180)} className={clsx(LEAD, 'hidden max-w-[600px] md:block')}>
          Someone you met at a meetup, a client from two jobs ago, the friend who said to keep them posted. Konex keeps them
          in one place and helps you write to them from your own Gmail, whether that&rsquo;s three people or three hundred.
          Each person gets an email addressed to them, and their replies come back to your inbox.
        </p>
      </div>

      <div className="lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:self-center">
        <HeroVisual />
      </div>

      <div data-reveal="up" style={after(270)} className="flex flex-col gap-4 lg:col-start-1 lg:row-start-2 lg:self-start lg:gap-6">
        <div className="grid grid-cols-2 gap-3 md:flex md:flex-wrap">
          <ButtonLink to="/login" size="lg" iconRight={ArrowRight} className="px-4 md:h-[58px] md:px-7 md:text-[17px]">
            <span className="md:hidden">Sign in</span>
            <span className="hidden md:inline">Sign in to Konex</span>
          </ButtonLink>
          <a
            href="#how"
            className="inline-flex h-14 items-center justify-center rounded-[18px] bg-card px-4 text-base font-extrabold text-foreground shadow-clay-sm transition hover:bg-secondary focus-ring md:h-[58px] md:px-6 md:text-[17px]"
          >
            <span className="md:hidden lg:inline xl:hidden">How it works</span>
            <span className="hidden md:inline lg:hidden xl:inline">See how it works</span>
          </a>
        </div>
        <p className="text-sm text-muted-foreground">New here? Someone who already uses Konex can add you. Then sign in with that email.</p>
      </div>
    </section>
  )
}

function Features() {
  const scroller = useRef<HTMLUListElement>(null)
  const [active, setActive] = useState(0)

  const onScroll = () => {
    const list = scroller.current
    const first = list?.firstElementChild as HTMLElement | null
    if (!list || !first) return
    const step = first.offsetWidth + 16
    setActive(Math.min(FEATURES.length - 1, Math.max(0, Math.round(list.scrollLeft / step))))
  }

  const scrollTo = (index: number) => {
    const card = scroller.current?.children[index] as HTMLElement | undefined
    card?.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'start' })
  }

  return (
    <section id="features" className="scroll-mt-20 bg-secondary py-16 md:py-24 xl:py-28">
      <div className={clsx(WRAP, 'flex flex-col gap-8 md:gap-12')}>
        <div className="flex max-w-[820px] flex-col gap-3.5">
          <Eyebrow className="bg-tone-sky text-tone-sky-ink shadow-tile">Features</Eyebrow>
          <h2 data-reveal="up" style={after(80)} className={H2}>Made for keeping up with people.</h2>
          <p data-reveal="up" style={after(160)} className={LEAD}>Your contacts and your messages live together, so writing to people you know takes a few minutes instead of an afternoon of copy and paste.</p>
        </div>

        <div className="flex flex-col gap-2">
          <ul
            ref={scroller}
            onScroll={onScroll}
            aria-label="Features"
            className={clsx(
              '-mx-5 flex snap-x snap-mandatory scroll-px-5 gap-4 overflow-x-auto px-5 pb-6 pt-1',
              '[scrollbar-width:none] [&::-webkit-scrollbar]:hidden',
              'md:mx-0 md:grid md:grid-cols-2 md:gap-[22px] md:overflow-visible md:p-0 lg:grid-cols-3',
            )}
          >
            {FEATURES.map((feature, index) => (
              <li
                key={feature.title}
                data-reveal="zoom"
                style={after((index % 3) * 90)}
                className={clsx(
                  'relative flex w-[80%] shrink-0 snap-start flex-col gap-3 overflow-hidden rounded-[28px] p-6 shadow-tile',
                  'md:w-auto md:bg-card md:shadow-clay md:hover:-translate-y-1.5',
                  feature.card,
                )}
              >
                <span aria-hidden="true" className="absolute -right-10 -top-10 h-32 w-32 rounded-full bg-white/35 md:hidden" />
                <span
                  className={clsx(
                    'relative flex h-16 w-16 items-center justify-center rounded-[20px] shadow-blob',
                    'md:h-[54px] md:w-[54px] md:rounded-[18px] md:shadow-tile',
                    feature.blob,
                  )}
                >
                  <feature.icon size={28} strokeWidth={2.2} aria-hidden="true" />
                </span>
                <h3 className="relative mt-1 font-display text-[22px] font-semibold leading-snug md:mt-0 md:text-[21px]">{feature.title}</h3>
                <p className={clsx('relative text-[15px] leading-relaxed md:text-muted-foreground', feature.ink)}>{feature.body}</p>
              </li>
            ))}
          </ul>
          <div className="flex justify-center gap-2 md:hidden">
            {FEATURES.map((feature, index) => (
              <button
                key={feature.title}
                type="button"
                aria-label={`Show feature ${index + 1}: ${feature.title}`}
                aria-current={index === active ? 'true' : undefined}
                onClick={() => scrollTo(index)}
                className={clsx('h-2.5 rounded-full transition-all focus-ring', index === active ? 'w-7 bg-primary shadow-btn' : 'w-2.5 bg-border')}
              />
            ))}
          </div>
        </div>
      </div>
    </section>
  )
}

function HowItWorks() {
  return (
    <section id="how" className={clsx(WRAP, 'flex scroll-mt-20 flex-col gap-8 py-16 md:gap-12 md:py-24 xl:py-28')}>
      <div className="flex max-w-[820px] flex-col gap-3.5">
        <Eyebrow className="bg-tone-peach text-tone-peach-ink shadow-tile">How it works</Eyebrow>
        <h2 data-reveal="up" style={after(80)} className={H2}>Three steps to getting back in touch.</h2>
      </div>

      <ol className="hidden gap-[22px] md:grid md:grid-cols-2 lg:grid-cols-3">
        {STEPS.map((step, index) => (
          <li key={step.title} data-reveal="up" style={after(index * 120)} className="flex flex-col overflow-hidden rounded-[28px] bg-card shadow-clay hover:-translate-y-1.5">
            <div className="flex flex-col gap-2.5 px-6 pb-[18px] pt-6">
              <span className="flex h-10 w-10 items-center justify-center rounded-[14px] bg-accent font-display text-xl font-semibold text-accent-foreground shadow-blob">
                {index + 1}
              </span>
              <h3 className="font-display text-[21px] font-semibold">{step.title}</h3>
              <p className="text-[15px] leading-relaxed text-muted-foreground">{step.body}</p>
            </div>
            <div className="mx-[18px] mb-[18px] h-[220px] overflow-hidden rounded-[18px] bg-card shadow-clay-sm">
              <img src={step.image} alt={step.alt} width={560} height={360} loading="lazy" className="block h-full w-full object-cover object-left-top" />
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
            <div data-reveal="left" style={after(120)} className={clsx('flex flex-col gap-2 rounded-[26px] p-4 pb-5 shadow-tile', step.card)}>
              <h3 className="font-display text-[21px] font-semibold">{step.title}</h3>
              <p className={clsx('text-[15px] leading-relaxed', step.ink)}>{step.body}</p>
              <div className={clsx('mt-2 overflow-hidden rounded-tile bg-card shadow-clay', index % 2 ? 'rotate-[1.2deg]' : '-rotate-[1.2deg]')}>
                <img src={step.image} alt={step.alt} width={560} height={360} loading="lazy" className="block h-40 w-full object-cover object-left-top" />
              </div>
            </div>
          </li>
        ))}
      </ol>
    </section>
  )
}

function ProgressChip({ icon: Icon, dot, delay, className, children }: { icon: LucideIcon; dot: string; delay: number; className: string; children: ReactNode }) {
  return (
    <span
      data-reveal="pop"
      style={after(delay)}
      className={clsx('absolute z-10 flex items-center gap-2 rounded-full bg-card py-1.5 pl-1.5 pr-3.5 text-[13px] font-extrabold shadow-clay-sm', className)}
    >
      <span className={clsx('flex h-7 w-7 items-center justify-center rounded-full shadow-blob', dot)}>
        <Icon size={15} strokeWidth={2.8} aria-hidden="true" />
      </span>
      {children}
    </span>
  )
}

function Progress() {
  return (
    <section className="pb-16 md:pb-24">
      <div className={WRAP}>
        <div data-reveal="zoom" className="hidden flex-wrap items-center gap-12 rounded-[36px] bg-card p-[clamp(28px,5vw,80px)] shadow-clay md:flex xl:gap-20">
          <div className="relative flex flex-[1_1_260px] justify-center">
            <span aria-hidden="true" data-reveal="pop" style={after(500)} className="float-a absolute left-[6%] top-[12%] h-14 w-14 rounded-full bg-tone-sky shadow-blob" />
            <span aria-hidden="true" data-reveal="pop" style={after(650)} className="float-c absolute bottom-[10%] right-[8%] h-10 w-10 -rotate-12 rounded-[13px] bg-accent shadow-blob" />
            <div data-reveal="rise" style={after(200)} className="relative w-[min(340px,80%)] rounded-[36px] bg-card p-2 shadow-shot">
              <img
                src="/landing/campaign-phone.webp"
                alt="Campaign progress on a phone with sent, failed and waiting counts and a Pause button"
                width={390}
                height={844}
                loading="lazy"
                className="block h-auto w-full rounded-[28px]"
              />
            </div>
          </div>
          <div className="flex flex-[1_1_380px] flex-col gap-5">
            <Eyebrow delay={150} className="bg-tone-mint text-tone-mint-ink shadow-tile">Campaign progress</Eyebrow>
            <h2 data-reveal="up" style={after(230)} className={H2}>Know who&rsquo;s heard from you.</h2>
            <p data-reveal="up" style={after(310)} className={LEAD}>Everyone on your list shows as sent, waiting or not delivered, with the time it went. No wondering whether your email actually went out.</p>
            <ul className="flex flex-col gap-3.5">
              {PROGRESS_POINTS.map((point, index) => (
                <li key={point.title} data-reveal="up" style={after(400 + index * 90)} className="flex items-start gap-3 text-base leading-normal">
                  <span className="-mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-[10px] bg-tone-mint text-tone-mint-ink">
                    <Check size={16} strokeWidth={2.8} aria-hidden="true" />
                  </span>
                  <span>
                    <b>{point.strong}</b> {point.lead}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </div>

        <div className="flex flex-col gap-5 md:hidden">
          <Eyebrow className="bg-tone-mint text-tone-mint-ink shadow-tile">Campaign progress</Eyebrow>
          <h2 data-reveal="up" style={after(80)} className={H2}>Know who&rsquo;s heard from you.</h2>
          <p data-reveal="up" style={after(160)} className={LEAD}>Everyone on your list shows as sent, waiting or not delivered, with the time it went.</p>
          <div data-reveal="zoom" className="relative h-[400px] overflow-hidden rounded-[32px] bg-tone-mint shadow-tile">
            <span aria-hidden="true" className="absolute -left-12 -top-12 h-44 w-44 rounded-full bg-white/30" />
            <span aria-hidden="true" className="absolute -bottom-10 -right-10 h-36 w-36 rounded-full bg-tone-mint-strong/25" />
            <span aria-hidden="true" data-reveal="pop" style={after(300)} className="float-b absolute right-5 top-6 h-10 w-10 rotate-12 rounded-[13px] bg-accent shadow-blob" />
            <div data-reveal="rise" style={after(150)} className="absolute left-1/2 top-9 w-[60%] -translate-x-1/2 rounded-[30px] bg-card p-1.5 shadow-shot">
              <img
                src="/landing/campaign-phone.webp"
                alt="Campaign progress on a phone: 72% sent"
                width={390}
                height={844}
                loading="lazy"
                className="block h-auto w-full rounded-[24px]"
              />
            </div>
            <ProgressChip icon={Check} dot="bg-tone-mint-strong text-white" delay={550} className="float-a left-3 top-[118px]">84 sent</ProgressChip>
            <ProgressChip icon={X} dot="bg-tone-rose-strong text-foreground" delay={720} className="float-b right-3 top-[210px]">2 failed</ProgressChip>
            <ProgressChip icon={Clock} dot="bg-tone-butter-strong text-foreground" delay={890} className="float-c bottom-9 left-4">34 waiting</ProgressChip>
          </div>
          <ul className="flex flex-col gap-3">
            {PROGRESS_POINTS.map((point, index) => (
              <li key={point.title} data-reveal="up" style={after(index * 90)} className="flex items-center gap-3.5 rounded-tile bg-card p-4 shadow-clay-sm">
                <span className={clsx('flex h-12 w-12 shrink-0 items-center justify-center rounded-[16px] shadow-blob', point.blob)}>
                  <point.icon size={22} strokeWidth={2.4} aria-hidden="true" />
                </span>
                <span className="flex min-w-0 flex-col gap-0.5">
                  <b className="text-[15px]">{point.title}</b>
                  <span className="text-[13px] leading-snug text-muted-foreground">{point.body}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  )
}

function ShareAndInstall() {
  return (
    <section className="pb-16 md:pb-24">
      <div className={clsx(WRAP, 'grid grid-cols-1 gap-6 md:grid-cols-2')}>
        <div data-reveal="left" className="flex flex-col gap-[18px] rounded-[36px] bg-tone-peach p-[clamp(26px,4vw,44px)] shadow-tile">
          <Eyebrow className="bg-white/70 text-tone-peach-ink">Sharing</Eyebrow>
          <h2 className={clsx(H2, 'text-[clamp(28px,3vw,38px)]')}>Pass contacts to a teammate.</h2>
          <p className={clsx(LEAD, 'text-tone-peach-ink')}>
            Pick the people, add a note about who they are, and send. Your teammate looks through the list first and only adds the ones they don&rsquo;t already have.
          </p>
          <div data-reveal="zoom" style={after(300)} className="mt-1.5 flex flex-col gap-3 rounded-[24px] bg-card p-4 shadow-clay-sm" aria-label="Example of contacts sent to you">
            <div className="flex items-center gap-3">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[15px] bg-tone-mint text-sm font-extrabold shadow-blob">PS</span>
              <span className="flex min-w-0 flex-col gap-0.5">
                <b className="text-[15px]">Priya Shah sent you 40 contacts</b>
                <span className="text-[13px] text-muted-foreground">People I met at the Pune design meetup. Worth a hello this week.</span>
              </span>
            </div>
            <div className="flex gap-2.5" aria-hidden="true">
              <span className="flex h-11 items-center rounded-[14px] bg-card px-4 text-sm font-extrabold shadow-clay-sm">Decline</span>
              <span className="flex h-11 flex-1 items-center justify-center rounded-[14px] bg-primary text-sm font-extrabold text-primary-foreground shadow-btn">
                Accept 38 new contacts
              </span>
            </div>
          </div>
        </div>

        <div data-reveal="right" style={after(120)} className="relative flex flex-col gap-[18px] overflow-hidden rounded-[36px] bg-tone-sky p-[clamp(26px,4vw,44px)] shadow-tile">
          <Eyebrow className="bg-white/70 text-tone-sky-ink">Install it</Eyebrow>
          <h2 className={clsx(H2, 'text-[clamp(28px,3vw,38px)]')}>On your phone and your desk.</h2>
          <p className={clsx(LEAD, 'text-tone-sky-ink')}>
            Add Konex to your home screen or dock and it opens like any other app. Handy for saving someone&rsquo;s details right after you meet them.
          </p>
          <div className="mt-1.5 flex items-end gap-[18px]">
            <img src="/konex-logo.png" alt="The Konex app icon" width={96} height={96} data-reveal="pop" style={after(380)} className="float-a h-24 w-24 drop-shadow-[0_14px_22px_rgba(30,42,59,0.3)]" />
            <div data-reveal="rise" style={after(460)} className="-mb-20 w-[150px] rounded-[26px] bg-card p-1.5 shadow-shot">
              <img
                src="/landing/overview-phone.webp"
                alt="The Konex overview on a phone"
                width={390}
                height={844}
                loading="lazy"
                className="block h-auto w-full rounded-[21px]"
              />
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}

function Faq() {
  return (
    <section id="faq" className={clsx(WRAP, 'flex scroll-mt-28 flex-col gap-8 pb-16 md:flex-row md:gap-10 md:pb-24')}>
      <div className="flex flex-col gap-3.5 md:flex-[1_1_300px]">
        <Eyebrow className="bg-tone-butter text-tone-butter-ink shadow-tile">Questions</Eyebrow>
        <h2 data-reveal="up" style={after(80)} className={H2}>Good to know.</h2>
        <p data-reveal="up" style={after(160)} className={LEAD}>Anything else? Ask whoever added you to Konex.</p>
      </div>
      <div className="flex flex-col gap-3.5 md:flex-[2_1_520px]">
        {FAQ.map((item, index) => (
          <details key={item.q} open={index === 0} data-reveal="up" style={after(index * 70)} className="group rounded-[22px] bg-card px-[22px] py-[18px] shadow-clay-sm">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-3 text-base font-extrabold focus-ring [&::-webkit-details-marker]:hidden">
              {item.q}
              <Plus size={18} strokeWidth={2.6} aria-hidden="true" className="shrink-0 text-muted-foreground transition group-open:rotate-45" />
            </summary>
            <p className="mt-2.5 text-[15px] leading-relaxed text-muted-foreground">{item.a}</p>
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
            <h2 className={clsx(H2, 'text-primary-foreground')}>Who have you been meaning to email?</h2>
            <p className="text-lg leading-relaxed text-primary-foreground/90">
              Sign in and write to them today. New to Konex? Ask someone who uses it to add you.
            </p>
          </div>
          <ButtonLink
            to="/login"
            variant="secondary"
            size="lg"
            iconRight={ArrowRight}
            className="relative h-[60px] rounded-[20px] px-[30px] text-[17px] !text-primary"
          >
            Sign in
          </ButtonLink>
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
        <Features />
        <HowItWorks />
        <Progress />
        <ShareAndInstall />
        <Faq />
        <ClosingBand />
      </main>
      <Footer />
    </div>
  )
}
