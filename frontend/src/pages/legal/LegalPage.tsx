import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'

export const CONTACT_EMAIL = 'ravitejastech@gmail.com'
export const OPERATOR = 'Spheo'
export const UPDATED = '11 December 2026'

export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3">
      <h2 className="font-display text-[22px] font-semibold leading-tight md:text-2xl">{title}</h2>
      {children}
    </section>
  )
}

export function P({ children }: { children: ReactNode }) {
  return <p className="leading-relaxed text-foreground/90">{children}</p>
}

export function List({ children }: { children: ReactNode }) {
  return <ul className="flex list-disc flex-col gap-2 pl-5 leading-relaxed text-foreground/90 marker:text-primary">{children}</ul>
}

export function A({ href, children }: { href: string; children: ReactNode }) {
  const external = /^https?:/.test(href)
  return (
    <a
      href={href}
      className="font-bold text-primary underline decoration-primary/40 underline-offset-2 hover:decoration-primary"
      {...(external ? { target: '_blank', rel: 'noreferrer' } : {})}
    >
      {children}
    </a>
  )
}

export function Mail() {
  return <A href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</A>
}

export default function LegalPage({ title, intro, children }: { title: string; intro: ReactNode; children: ReactNode }) {
  return (
    <div className="min-h-dvh bg-background text-foreground">
      <header className="mx-auto flex w-full max-w-3xl items-center gap-3 px-5 pb-2 pt-6 md:px-8 md:pt-10">
        <Link to="/" className="flex items-center gap-2.5 rounded-[12px] focus-ring">
          <img src="/konex-logo.png" alt="" width={40} height={40} className="h-10 w-10 rounded-[12px] shadow-blob" />
          <span className="font-display text-xl font-semibold">Konex</span>
        </Link>
        <Link to="/login" className="ml-auto rounded-[8px] text-sm font-extrabold text-primary focus-ring">Sign in</Link>
      </header>

      <main className="mx-auto flex w-full max-w-3xl flex-col gap-8 px-5 pb-16 pt-6 text-[15px] md:px-8 md:pt-10 md:text-base">
        <div className="flex flex-col gap-3">
          <h1 className="font-display text-[34px] font-semibold leading-tight md:text-[44px]">{title}</h1>
          <p className="text-sm font-semibold text-muted-foreground">Last updated {UPDATED}</p>
          <div className="text-[17px] leading-relaxed text-muted-foreground">{intro}</div>
        </div>
        <div className="flex flex-col gap-9 rounded-card bg-card px-5 py-7 shadow-clay md:px-10 md:py-10">{children}</div>
      </main>

      <footer className="mx-auto flex w-full max-w-3xl flex-wrap items-center gap-x-5 gap-y-2 px-5 pb-10 text-sm text-muted-foreground md:px-8">
        <span>
          <b className="text-foreground">Konex</b> is run by {OPERATOR}
        </span>
        <nav aria-label="Legal" className="ml-auto flex gap-4">
          <Link to="/" className="font-bold hover:text-foreground">Home</Link>
          <Link to="/privacy" className="font-bold hover:text-foreground">Privacy</Link>
          <Link to="/terms" className="font-bold hover:text-foreground">Terms</Link>
        </nav>
      </footer>
    </div>
  )
}
