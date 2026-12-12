---
paths:
  - "frontend/**"
---

# Frontend rules

React 18 + TypeScript (strict) + Vite + Tailwind + @tanstack/react-query + react-router 6.

## Structure

```
src/App.tsx                 routes
src/components/ui/          design-system components (see design-system rule)
src/components/layout/      AppShell, Sidebar (desktop), MobileTabBar (mobile), nav config
src/pages/<area>/           one folder per place: overview, campaigns, contacts, templates, settings
src/api/                    data access, one file per area; pages never call supabase or axios directly
src/lib/                    supabase client, formatting, small helpers
src/store/auth.ts           signed-in user (zustand)
```

Routes: `/` (public landing page, `src/pages/landing/Landing.tsx`; signed-in people are sent to
`/overview`), `/overview` (default after sign-in), `/campaigns`, `/campaigns/new`, `/campaigns/:id`,
`/contacts`, `/contacts/new`, `/contacts/:id`, `/contacts/import`, `/templates`, `/templates/new`,
`/templates/:id`, `/settings`, `/settings/accounts`, `/settings/people`, `/settings/password`,
`/login`. Flow routes (`*/new`, `/:id` editors, `/contacts/import`, `/settings/password`) hide the
mobile tab bar.

## Public pages, pre-rendering and SEO

- `/`, `/privacy` and `/terms` are pre-rendered at build time so search engines and AI crawlers get real HTML.
  `yarn build` runs `scripts/prerender.mjs` after `vite build`: it renders `AppRoutes` through
  `src/entry-prerender.tsx` and writes `dist/index.html`, `privacy.html` and `terms.html`, plus `app.html` (the
  empty shell, `noindex`) that `vercel.json` serves for every other route, `llms.txt`, and, when a site URL is known,
  `sitemap.xml` and the `Sitemap:` line in `robots.txt`.
- `main.tsx` hydrates a pre-rendered page (`#root[data-prerendered]` matching the path, signed out) and client-renders
  everything else. Keep public pages render-safe: no `window`, `document` or `localStorage` during render (only in
  effects and handlers), and render the same output on the server and the first client render.
- Landing copy that is also structured data (intro, definition, features, steps, FAQ) lives in
  `src/pages/landing/content.ts`; the page, the JSON-LD (SoftwareApplication, FAQPage) and `llms.txt` all read
  it. The landing page, JSON-LD and `llms.txt` carry no prices and no recruiter-contact counts or promises. Change copy there. Titles come from `titleFor()` in `DocumentTitle.tsx`; descriptions and the site
  URL from `src/constants/site.ts` (`SITE_URL`, else the `SITE_URL` env var, else Vercel's
  `VERCEL_PROJECT_PRODUCTION_URL`; with none, canonical links and the sitemap are skipped).
- `index.html` has a `<!--seo-->…<!--/seo-->` block (defaults: title Konex, `noindex`) that the script replaces per
  page. Keep the markers. A new public page needs an entry in `pages()` in `entry-prerender.tsx`, a description in
  `PAGE_DESCRIPTIONS`, and a rewrite to its `.html` in `vercel.json`.
- Wording: one H1 per page, descriptive H2s (questions where natural), FAQ answers that answer in the first sentence
  and name Konex instead of "it", so search snippets and AI answers can quote them on their own.

## Data access

- Plain tables (`leads`, `email_templates`, reading `email_blasts` / `email_blast_leads`,
  `sender_accounts`, `users`): `src/api/records.ts` helpers over supabase-js
  (`listRecordPage`, `listRecords`, `countRecords`, `getRecord`, `createRecord`, `updateRecord`,
  `deleteRecord`). Filters are callbacks on the query builder: `filter: (q) => q.ilike('name', …)`.
  Escape user search with `escapeLike` and `orFilterValue`.
- Anything with business rules, Gmail or secrets: the `api` Edge Function through the axios client
  in `src/api/client.ts` (`api.post('/email/campaigns/:id/recipients', …)`). It attaches the
  Supabase session token itself.
- Stats: `supabase.rpc('overview_stats', { p_period })`.
- Server state lives in react-query. Query keys start with the area: `['contacts', page, search]`.
  Invalidate the area's keys after a mutation. Use `placeholderData: keepPreviousData` for paged
  lists so pages don't flash.
- Pagination: `PAGE_SIZE = 10` from `src/lib/paging.ts`; page number lives in the URL
  (`?page=2`) so back/forward and reloads keep it.

## Errors and feedback

- Show errors with `apiMessage(error, 'Fallback text')` from `src/lib/apiMessage.ts`; it understands
  Edge Function errors (`{message}`) and table errors from `records.ts`.
- Toasts (`react-hot-toast`) confirm completed actions in a few words ("Contact saved").
- Never leave a spinner without a timeout path: failed queries render an error state with Retry.

## Auth

- Email + password through Supabase Auth (`src/api/auth.ts`). There are no roles or modules.
  Each person sees only their own contacts, templates, campaigns, email accounts and stats (RLS does
  the filtering, so queries don't add an owner filter); people send contacts to each other through
  `src/api/sharing.ts`. `ProtectedRoute` only checks that someone is signed in.
- People are created by other people (Settings › People); there is no public sign-up.

## Forms

- Controlled inputs with the `TextField` family; validate on submit and next to the field.
- Email must look like an email; name and email are required for contacts.
- Disable the submit button while saving and show the saving state in its label.

## Installable app (PWA)

- `public/site.webmanifest` (start URL `/overview`, sage theme, shortcuts), icons in `public/`
  (`icon-192.png`, `icon-512.png`, `icon-maskable-512.png`, `apple-touch-icon.png`, `favicon-32/64.png`,
  and `konex-logo.png` for the sidebar and sign-in), all cut from the clay "K + paper plane" logo in
  `design/konex-logo-source.png`, and `public/sw.js`, registered from `src/lib/install.ts`.
- The service worker only handles same-origin GETs: page loads are network-first with the last
  `index.html` as the offline fallback; `/assets/*` (hashed) are cache-first and the old build's files
  are dropped when a new build loads. It never touches Supabase calls. Bump the cache names in `sw.js`
  when you change what it caches.
- `useInstallApp()` gives the browser's install prompt (Settings shows an "Install Konex" card, or the
  Share › Add to Home Screen steps on iPhone). Hosting must serve `sw.js` without long caching.

## Checking your work

```sh
cd frontend && node_modules/.bin/tsc -b --pretty false   # must report nothing
cd frontend && node_modules/.bin/vite build
```

Look at both widths before calling a screen done: 390px (mobile canvas size) and ≥ 1280px.
