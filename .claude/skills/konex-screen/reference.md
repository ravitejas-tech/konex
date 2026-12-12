# Konex UI reference

Everything below is exported from `src/components/ui` (`import { Button, Card } from '../../components/ui'`).
Tones come from `src/lib/tones.ts`: `'sky' | 'peach' | 'butter' | 'mint' | 'rose' | 'pistachio' | 'muted'`.

## Actions

| Component | Props | Notes |
| --- | --- | --- |
| `Button` | `variant?: 'primary' \| 'secondary' \| 'accent' \| 'danger' \| 'ghost'`, `size?: 'sm' \| 'md' \| 'lg'`, `icon?`, `iconRight?` (LucideIcon), `block?`, plus every `<button>` prop | Defaults to `type="button"`, primary, md (44px). Use `lg` (56px) for the main action in an `ActionBar`. |
| `ButtonLink` | same style props + react-router `LinkProps` | A link that looks like a button. |
| `ButtonAnchor` | same style props + `<a>` attributes (`href`, `target`, `rel`) | A button-styled plain link: in-page anchors (`#plans`) and external URLs (WhatsApp). |
| `IconButton` | `icon`, `label` (becomes `aria-label` and `title`), `variant?: 'secondary' \| 'primary' \| 'danger'`, `size?: 'md' \| 'lg'` | 44px clay square. |
| `IconLink` | `icon`, `label`, `LinkProps` | Used by `PageHeader` for back/close. |

## Surfaces

| Component | Props | Notes |
| --- | --- | --- |
| `Card` | `variant?: 'raised' \| 'soft' \| 'row' \| 'tone'`, `tone?`, `padded?` (default true), div props | raised = white `shadow-clay` section (rounded-card); soft = `bg-secondary`; row = list row (`rounded-tile`, `shadow-clay-sm`); tone = pastel tile of `tone`. |
| `IconBlob` | `icon`, `tone`, `size?: 'sm' \| 'md' \| 'lg'` | Glossy coloured icon object. |
| `StatTile` | `tone`, `value`, `label`, `hint?` | Overview stat tiles. |
| `StatusPill` | `tone`, `children` | Always a word ("Sent"), never colour alone. Map campaign status with `CAMPAIGN_STATUS[status]` → `{label, tone}`. |
| `Avatar` | `name`, `size?` (px, default 44), `tone?` | Initials; tone defaults to `toneFor(name)`. |

## Inputs

| Component | Props | Notes |
| --- | --- | --- |
| `TextField` | `label`, `hint?`, `error?`, `optional?`, plus `<input>` props | Label above, error below with `aria-describedby`. |
| `TextArea` | same + `rows?` (default 6) | |
| `PasswordField` | `label`, `hint?`, `error?`, `action?` (node on the label row, e.g. a Generate button), `visible?` + `onVisibleChange?` (optional control), plus `<input>` props | Built-in show/hide button. |
| `SelectField` | same + `<select>` props and `<option>` children | |
| `SearchField` | `value`, `onChange(value)`, `placeholder`, `label?`, `className?` | 52px well with a search icon. Debounce with `useDebounced` from `src/lib/useDebounced.ts`. |
| `Segmented<T>` | `options: {value, label, count?}[]`, `value`, `onChange`, `label`, `className?` | 2–4 mutually exclusive views (Overview period, recipient filter). |
| `FilterChips<T>` | `options: {value, label, count?}[]`, `value`, `onChange`, `label` | Status filters with counts; scrolls sideways on mobile. |
| `CheckRow` | `checked`, `onChange(checked)`, `title`, `subtitle?`, `aside?`, `disabled?` | Picker rows (campaign contacts). |
| `Stepper` | `steps: string[]`, `current` (0-based) | New campaign: Message · Contacts · Review. |

## Page structure

| Component | Props | Notes |
| --- | --- | --- |
| `PageHeader` | `title`, `subtitle?`, `back?` (path), `close?` (path), `actions?` | Top-level screens: no back, 26–28px title, actions on the right. Flows: `back` or `close`, 22px title. |
| `SectionTitle` | `children`, `action?` | Display-font section heading with an optional link on the right. |
| `EmptyState` | `icon`, `tone`, `title`, `body?`, `action?` | One clear action. |
| `Skeleton` | `rows?` (4), `height?` (72) | Loading placeholder rows. |
| `ActionBar` | `children`, `className?` | Sticky bottom bar on mobile (adds its own spacer), right-aligned row on desktop. Only on flow routes. |
| `ProgressBar` | `value` (0–100), `label?` | |
| `ProgressRing` | `value`, `size?` (104), `caption?` | Campaign detail. |
| `Pagination` | `page`, `pageSize`, `total`, `onPageChange` | Renders nothing when `total` is 0. Pair with `usePageParam()` and `PAGE_SIZE` from `src/lib/paging.ts`. |
| `Sheet` | `open`, `onClose`, `title`, `children`, `footer?` | Bottom sheet on mobile, centred dialog on desktop. Escape and backdrop close it. |

## Helpers

- `src/lib/paging.ts`: `PAGE_SIZE` (10), `usePageParam(param = 'page')` → `[page, setPage]` kept in the URL.
- `src/lib/format.ts`: `shortDate`, `shortTime`, `dateTime`, `plural(count, 'contact')`.
- `src/lib/useDebounced.ts`: `useDebounced(value, 300)`.
- `src/lib/tones.ts`: `TONES[tone]` → `{tile, strong, ink, onStrong}` class names, `toneFor(seed)`, `CAMPAIGN_STATUS`.
- `src/lib/apiMessage.ts`: `apiMessage(error, fallback)`.
- `src/lib/confirmToast.tsx`: `confirmToast({ message, confirmText, onConfirm })` for destructive actions.
- `src/lib/formatCount.ts`: `formatCount(12400)` → `"12.4k"` for big stat numbers.

## Data access (src/api)

| File | Exports |
| --- | --- |
| `contacts.ts` | `listContacts({page, search})`, `listContactIds(search)`, `countContacts(search)`, `getContact`, `createContact`, `updateContact`, `deleteContact`, `planCsvImport(file)`, `runCsvImport(plan)`, `EMAIL_PATTERN` |
| `templates.ts` | `listTemplates({page, search})`, `listAllTemplates()`, `getTemplate`, `createTemplate(input, createdBy)`, `updateTemplate`, `deleteTemplate`, `htmlToText`, `MERGE_FIELDS`, `personalise(text, values)` |
| `campaigns.ts` | `listCampaigns({page, status, search})`, `campaignCounts(search)`, `listSendingCampaigns()`, `getCampaign(id)` (Edge Function, has `next_batch_at`), `listRecipients(id, {page, filter})`, `listRecipientLeadIds(id)`, `createCampaign`, `updateCampaign` (drafts only), `setRecipients(id, leadIds)`, `sendCampaign`, `retryCampaign`, `pauseCampaign`, `resumeCampaign`, `sendTestEmail`, `deleteCampaign`, `campaignProgress`, `estimateSend` |
| `attachments.ts` | `uploadAttachment(file)`, `attachmentRefs`, `attachmentsSize`, `formatBytes`, `blockedByGmail`, `MAX_ATTACHMENTS`, `MAX_ATTACHMENT_BYTES`; the form section is `src/components/AttachmentsField.tsx` |
| `accounts.ts` | `listEmailAccounts`, `updateEmailAccount`, `deleteEmailAccount`, `gmailConnectUrl({name, isDefault, accountId})`, `testEmailAccount`, `GMAIL_ERRORS` |
| `people.ts` | `listPeople`, `addPerson({name, email, password})`, `updatePerson`, `removePerson` |
| `overview.ts` | `getOverviewStats(period)` |
| `sharing.ts` | `listPendingShares`, `countPendingShares`, `countSentShares`, `listShareHistory(box, page)`, `getShare`, `listSharedContacts(shareId, page)`, `countAlreadyYours`, `listShareRecipients`, `shareContacts(recipientId, leadIds, note)`, `acceptShare`, `declineShare`, `cancelShare` |
| `auth.ts` | `authenticateUser`, `signOut`, `changePassword(current, next)` |

All list functions return `RecordPage<T>` = `{ items, page, perPage, totalItems, totalPages }`.
