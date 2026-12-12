import { StrictMode } from 'react'
import { StaticRouter } from 'react-router-dom/server'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { AppRoutes } from './App'
import AppToaster from './components/AppToaster'
import { titleFor } from './components/DocumentTitle'
import { HOME_DESCRIPTION, PAGE_DESCRIPTIONS, SITE_NAME, SITE_URL } from './constants/site'
import { AUDIENCE, DEFINITION, FAQ, FEATURES, STEPS } from './pages/landing/content'
import { OPERATOR } from './pages/legal/LegalPage'

export { SITE_URL }

export interface PrerenderPage {
  path: string
  file: string
  head: string
}

export function element(url: string) {
  return (
    <StrictMode>
      <QueryClientProvider client={new QueryClient()}>
        <StaticRouter location={url}>
          <AppRoutes />
        </StaticRouter>
        <AppToaster />
      </QueryClientProvider>
    </StrictMode>
  )
}

function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

function jsonLd(data: object): string {
  return `<script type="application/ld+json">${JSON.stringify(data).replace(/</g, '\\u003c')}</script>`
}

function head(path: string, description: string, siteUrl: string, structured: object[] = []): string {
  const title = titleFor(path)
  const url = siteUrl ? `${siteUrl}${path}` : ''
  return [
    `<title>${escapeHtml(title)}</title>`,
    `<meta name="description" content="${escapeHtml(description)}" />`,
    '<meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1" />',
    url && `<link rel="canonical" href="${escapeHtml(url)}" />`,
    '<meta property="og:type" content="website" />',
    `<meta property="og:site_name" content="${SITE_NAME}" />`,
    `<meta property="og:title" content="${escapeHtml(title)}" />`,
    `<meta property="og:description" content="${escapeHtml(description)}" />`,
    url && `<meta property="og:url" content="${escapeHtml(url)}" />`,
    siteUrl && `<meta property="og:image" content="${escapeHtml(siteUrl)}/icon-512.png" />`,
    '<meta name="twitter:card" content="summary" />',
    ...structured.map(jsonLd),
  ]
    .filter(Boolean)
    .join('\n    ')
}

function homeStructuredData(siteUrl: string): object[] {
  const home = siteUrl ? `${siteUrl}/` : ''
  return [
    {
      '@context': 'https://schema.org',
      '@type': 'SoftwareApplication',
      name: SITE_NAME,
      description: DEFINITION,
      applicationCategory: 'BusinessApplication',
      operatingSystem: 'Web browser',
      featureList: FEATURES,
      audience: { '@type': 'Audience', audienceType: 'Job seekers' },
      publisher: { '@type': 'Organization', name: OPERATOR },
      ...(home ? { url: home, image: `${siteUrl}/icon-512.png` } : {}),
    },
    {
      '@context': 'https://schema.org',
      '@type': 'FAQPage',
      mainEntity: FAQ.map(({ q, a }) => ({
        '@type': 'Question',
        name: q,
        acceptedAnswer: { '@type': 'Answer', text: a },
      })),
    },
  ]
}

export function pages(siteUrl: string): PrerenderPage[] {
  return [
    { path: '/', file: 'index.html', head: head('/', HOME_DESCRIPTION, siteUrl, homeStructuredData(siteUrl)) },
    { path: '/privacy', file: 'privacy.html', head: head('/privacy', PAGE_DESCRIPTIONS['/privacy'], siteUrl) },
    { path: '/terms', file: 'terms.html', head: head('/terms', PAGE_DESCRIPTIONS['/terms'], siteUrl) },
  ]
}

export function llmsTxt(siteUrl: string): string {
  return [
    `# ${SITE_NAME}`,
    '',
    `> ${DEFINITION}`,
    '',
    AUDIENCE,
    '',
    '## Features',
    '',
    ...FEATURES.map((feature) => `- ${feature}`),
    '',
    '## How it works',
    '',
    ...STEPS.map((step, index) => `${index + 1}. ${step.title}. ${step.body}`),
    '',
    '## Questions',
    '',
    ...FAQ.flatMap(({ q, a }) => [`### ${q}`, '', a, '']),
    '## Pages',
    '',
    `- [Home](${siteUrl}/)`,
    `- [Privacy policy](${siteUrl}/privacy)`,
    `- [Terms of service](${siteUrl}/terms)`,
    '',
  ].join('\n')
}
