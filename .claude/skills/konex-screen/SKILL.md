---
name: konex-screen
description: Build or change a Konex frontend screen in the Konex Clay (claymorphism) design - list pages, forms, flows, settings - so it matches the approved canvas on mobile and keeps the sidebar layout on desktop. Use for any new page, any restyle, and any change to how a screen looks or behaves.
---

# Building a Konex screen

The design-system and frontend rules in `.claude/rules/` apply. This skill is the checklist.

## 1. Find the design

Open the canvas (https://claude.ai/artifact/4r3prJnD993jGRs41rS2tG, page "Screens") and find the
artboard for the screen. If there is none, design it there first and get the user's OK: new screens
are not invented in code. Note its tone (Campaigns = sky, Contacts = peach, Templates = butter,
Settings = mint, Overview = pistachio), its single primary action, and its list/pagination needs.

## 2. Build with the components

- Page file in `src/pages/<area>/`, route in `src/App.tsx`, data functions in `src/api/<area>.ts`.
- Compose from `src/components/ui` (props in [reference.md](reference.md)). The usual skeleton:

```tsx
<>
  <PageHeader title="Contacts" subtitle="240 people in your network"
    actions={<ButtonLink to="/contacts/new" icon={Plus}>New</ButtonLink>} />
  <SearchField value={search} onChange={setSearch} placeholder="Name, email or company" />
  {query.isLoading ? <Skeleton rows={5} /> : query.isError ? <EmptyState tone="rose" … /> : …}
  <Pagination page={page} pageSize={PAGE_SIZE} total={total} onPageChange={setPage} />
</>
```

- Lists: desktop may render a table (`hidden md:block`), mobile renders clay rows (`md:hidden`);
  both come from the same query and share `Pagination`.
- Forms and flows: fields in a `Card`, the main action in `ActionBar` (sticky at the bottom on
  mobile, right-aligned under the form on desktop). Flow routes hide the mobile tab bar (add the
  path to `FLOW_ROUTES` in `src/components/layout/nav.ts`).
- Use the tone for the screen's icon blobs and tiles; status pills use `StatusPill` with the status
  tone (sending sky, sent mint, failed rose, draft muted, paused butter).

## 3. States and details

- Loading, empty (with one action) and error (with Retry) states.
- Page number in the URL (`?page=`); `keepPreviousData` on paged queries.
- Confirm destructive actions, saying what will be lost.
- Labels on every input, `aria-label` on icon-only buttons, 44px touch targets.
- UI names only: Contacts, Campaigns, Templates, Email accounts, People.

## 4. Check it

```sh
cd frontend && node_modules/.bin/tsc -b --pretty false && node_modules/.bin/vite build
```

Then look at it at 390px and at 1280px+ (`yarn dev`), against the canvas artboard.
