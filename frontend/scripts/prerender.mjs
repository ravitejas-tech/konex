import { appendFile, readFile, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { Writable } from 'node:stream'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { renderToPipeableStream } from 'react-dom/server'
import { build } from 'vite'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const dist = path.join(root, 'dist')
const ssrDir = path.join(root, 'node_modules', '.konex-prerender')
const SEO_BLOCK = /<!--seo-->[\s\S]*?<!--\/seo-->/
const EMPTY_ROOT = '<div id="root"></div>'

process.env.VITE_SUPABASE_URL ||= 'https://prerender.invalid'
process.env.VITE_SUPABASE_PUBLISHABLE_KEY ||= 'prerender'

await build({
  root,
  logLevel: 'warn',
  build: { ssr: 'src/entry-prerender.tsx', outDir: ssrDir, emptyOutDir: true, copyPublicDir: false },
})

const entry = await import(pathToFileURL(path.join(ssrDir, 'entry-prerender.js')).href)

function render(url) {
  return new Promise((resolve, reject) => {
    let html = ''
    const sink = new Writable({
      write(chunk, _encoding, done) {
        html += chunk.toString()
        done()
      },
      final(done) {
        resolve(html)
        done()
      },
    })
    const stream = renderToPipeableStream(entry.element(url), {
      onAllReady: () => stream.pipe(sink),
      onShellError: reject,
      onError: reject,
    })
  })
}

const vercelUrl = process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : ''
const siteUrl = (entry.SITE_URL || process.env.SITE_URL || vercelUrl).replace(/\/+$/, '')

const template = await readFile(path.join(dist, 'index.html'), 'utf8')
if (!SEO_BLOCK.test(template) || !template.includes(EMPTY_ROOT)) {
  throw new Error('index.html needs a <!--seo-->…<!--/seo--> block and an empty <div id="root"></div>')
}
await writeFile(path.join(dist, 'app.html'), template)

const pages = entry.pages(siteUrl)
for (const page of pages) {
  const body = await render(page.path)
  const html = template
    .replace(SEO_BLOCK, () => `<!--seo-->\n    ${page.head}\n    <!--/seo-->`)
    .replace(EMPTY_ROOT, () => `<div id="root" data-prerendered="${page.path}">${body}</div>`)
  await writeFile(path.join(dist, page.file), html)
}

await writeFile(path.join(dist, 'llms.txt'), entry.llmsTxt(siteUrl))

if (siteUrl) {
  const urls = pages.map((page) => `  <url><loc>${siteUrl}${page.path}</loc></url>`).join('\n')
  await writeFile(
    path.join(dist, 'sitemap.xml'),
    `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`,
  )
  await appendFile(path.join(dist, 'robots.txt'), `\nSitemap: ${siteUrl}/sitemap.xml\n`)
}

await rm(ssrDir, { recursive: true, force: true })
console.log(`Pre-rendered ${pages.map((page) => page.path).join(', ')}${siteUrl ? ` for ${siteUrl}` : ' (no site URL: canonical links and sitemap skipped)'}`)
process.exit(0)
