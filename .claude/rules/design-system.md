---
paths:
  - "frontend/src/**/*.{ts,tsx,css}"
  - "frontend/index.html"
  - "frontend/tailwind.config.js"
---

# Konex Clay design system

Claymorphism: puffy, rounded, softly lit surfaces on a calm sage ground. The approved screens live on
the design canvas (https://claude.ai/artifact/4r3prJnD993jGRs41rS2tG); match them. Light theme only.

## Tokens (defined in `src/index.css`, exposed through `tailwind.config.js`)

Never hard-code a hex value in a component; use these classes.

| Role | Value | Tailwind |
| --- | --- | --- |
| Page ground (sage) | #EDF3F0 | `bg-background` |
| Ink text | #1E2A3B | `text-foreground` |
| Secondary text (slate) | #4C5969 / #5B6878 | `text-muted-foreground` |
| Raised surface (clay white) | #FFFFFF | `bg-card` |
| Soft surface | #F7FBF9 | `bg-secondary` |
| Pressed well (inputs, tracks) | #E6EEEA | `bg-muted` |
| Primary action (lagoon) | #13796F | `bg-primary text-primary-foreground` |
| Attention (tangerine) | #FF8A4C | `bg-accent text-accent-foreground` (ink text, never white) |
| Danger text | #B0284E | `text-destructive` |

Module tones (pastel tile + strong clay object + readable ink text):

| Tone | Used for | Tile | Object | Text on tile |
| --- | --- | --- | --- | --- |
| sky | Campaigns, "sending" | `bg-tone-sky` | `bg-tone-sky-strong` | `text-tone-sky-ink` |
| peach | Contacts | `bg-tone-peach` | `bg-tone-peach-strong` | `text-tone-peach-ink` |
| butter | Templates | `bg-tone-butter` | `bg-tone-butter-strong` | `text-tone-butter-ink` |
| mint | Sent / success, Settings | `bg-tone-mint` | `bg-tone-mint-strong` | `text-tone-mint-ink` |
| rose | Failed / errors | `bg-tone-rose` | `bg-tone-rose-strong` | `text-tone-rose-ink` |
| pistachio | Overview | `bg-tone-pistachio` | `bg-tone-pistachio-strong` | `text-tone-pistachio-ink` |

Theme colours are wrapped in `color-mix()` in `tailwind.config.js`, so opacity modifiers work on
them (`bg-background/80`, `border-primary/30`).

Contrast: body text ≥ 4.5:1. White text only on `bg-primary` or ink. Status is never colour alone:
always a word too ("Sent", "Failed").

## Type

- `font-display` (Fredoka 500/600): screen titles 22–26px, big numbers, section headings 18–19px.
- `font-sans` (Nunito 400–800): everything else. Body 14–15px / 1.5, labels 14px bold, captions
  12–13px semibold `text-muted-foreground`.

## Clay surfaces

| Class | Look | Use |
| --- | --- | --- |
| `shadow-clay` | big soft lift + inner highlight | main cards and sections |
| `shadow-clay-sm` | small lift | list rows, secondary buttons, chips, icon buttons |
| `shadow-tile` | pastel tile depth | stat tiles, module tiles, status pills |
| `shadow-blob` | glossy coloured object | icon blobs, avatars, decorative shapes |
| `shadow-well` | pressed in | inputs, search, progress tracks, segmented controls |
| `shadow-btn` | lagoon glow | the primary button, active tab, selected chip |

Radii: `rounded-card` (28px) sections, `rounded-tile` (20px) tiles and rows, `rounded-control`
(16px) inputs and buttons, `rounded-full` chips and pills. Spacing on a 4px grid; screen gutter 20px
on mobile; touch targets at least 44px tall.

## Components (`src/components/ui`, import from `../components/ui`)

Use these instead of re-creating markup: `Button`, `ButtonLink`, `IconButton`, `Card`, `StatTile`,
`StatusPill`, `TextField`, `TextArea`, `SelectField`, `SearchField`, `Segmented`, `FilterChips`,
`Pagination`, `ProgressBar`, `ProgressRing`, `Avatar`, `PageHeader`, `EmptyState`, `Sheet`,
`ActionBar`, `Stepper`, `CheckRow`, `Skeleton`. Their props are in
`.claude/skills/konex-screen/reference.md`. Extend a component rather than forking its styles.

Icons: `lucide-react`, stroke 2.2, 18–22px. No emoji in UI.

## Layout: one codebase, two layouts

- **Desktop (≥ `md`, 768px)**: keep the established layout. Left sidebar (`Sidebar`) with the five
  places, content area with `PageHeader` (title, subtitle, actions on the right), tables are fine
  for long lists. Use the width: `AppShell` caps content at 1600px; short forms sit in a centred
  `max-w-5xl` with fields two or three to a row (`grid grid-cols-1 md:grid-cols-2`), editors and
  the campaign flow use `max-w-7xl`, and review-style screens split into columns on `lg`. Always
  start a grid with `grid-cols-1` so wide children (the editor toolbar) can't push it past the
  screen on mobile.
- **Mobile (< `md`)**: the canvas designs. No sidebar; the floating clay `MobileTabBar` at the
  bottom (Overview · Campaigns · Contacts · Templates · Settings). Lists become clay cards. Forms and
  flows hide the tab bar and put their main action in a sticky `ActionBar` at the bottom.
- Build responsive with Tailwind (`md:` prefixes, `hidden md:block` / `md:hidden` pairs for a
  table vs card list). Never ship a layout that only works at one width.

## Motion (marketing pages)

The landing page (`src/pages/landing/Landing.tsx`) animates on scroll with CSS only: put
`data-reveal="up|left|right|zoom|rise|pop|draw"` on an element and `style={after(ms)}` for a stagger;
`useScrollReveal()` adds `data-shown` when it enters the viewport. Ambient float: `float-a|b|c`; a
drawn line: `draw-in` on an SVG path with `pathLength={1}`. All of it lives in `src/index.css` inside
`prefers-reduced-motion: no-preference`, so reduced-motion users get the content without movement.
Hero content above the fold uses the `intro` class instead (a CSS-only load animation, delays via
`style={after(ms)}`) so it shows at first paint before JavaScript loads. Keep app screens calm: no scroll reveals
inside the signed-in app.

## Patterns that every screen follows

- Every list that can grow is paginated with `Pagination`, 10 items per page, "Showing 11–20 of 240".
- Every screen has loading (`Skeleton`), empty (`EmptyState` with one clear action) and error states.
- One primary action per screen. The Overview header has no "New" button.
- Filters: `FilterChips` with counts for status; `Segmented` for 2–4 mutually exclusive views or
  periods. The Overview period switch sits below the stat tiles.
- Destructive actions ask for confirmation and say what will be lost.
- Copy is short and plain: "Add contact", "Send to 48 contacts", "Reconnect Gmail". Use the UI
  names (Contacts, Campaigns, Email accounts, People), never leads/blasts/senders/users.
