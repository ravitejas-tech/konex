import { useEffect, useMemo, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Film, ImageIcon, ImagePlus, Loader2, Wallet, X } from 'lucide-react'
import toast from 'react-hot-toast'
import {
  addPostReferences, cancelVisual, confirmVisual, discardVisual, getVisualBudget, listVisualGenerators, prepareVisual, removePostReference,
  type PreparedVisual, type SocialPost, type VisualGenerator, type VisualOptions,
} from '../api/calendar'
import { fileUrl } from '../api/design'
import { apiMessage } from '../lib/apiMessage'

const field = 'w-full rounded-md border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-primary'
const usd = (n: number) => `$${n < 1 ? n.toFixed(3) : n.toFixed(2)}`
const isVideoFile = (name: string) => name.toLowerCase().endsWith('.mp4')

function defaultOptions(generator: VisualGenerator | undefined, post: SocialPost): VisualOptions {
  return {
    generator: generator?.key ?? '',
    tier: 'draft',
    duration: generator?.durations?.[0],
    resolution: generator?.resolutions?.includes('720p') ? '720p' : generator?.resolutions?.[0],
    audio: false,
    use_brand_references: !generator?.needs_start_image,
    use_current_visual: !!post.visual && !!generator?.needs_start_image,
    instruction: '',
  }
}

/**
 * Visual generation with cost control: the user picks a Higgsfield generator suited to the post
 * format, attaches references, gets an exact quote, and only then spends.
 */
export default function PostVisualStudio({ post, onChanged }: { post: SocialPost; onChanged: () => void }) {
  const qc = useQueryClient()
  const fileInput = useRef<HTMLInputElement>(null)
  const { data: catalog } = useQuery({ queryKey: ['visual-generators'], queryFn: listVisualGenerators, staleTime: Infinity })
  const { data: budget } = useQuery({ queryKey: ['visual-budget'], queryFn: getVisualBudget })

  const offered = useMemo(() => catalog?.generators.filter((g) => g.formats.includes(post.format)) ?? [], [catalog, post.format])
  const [options, setOptions] = useState<VisualOptions | null>(null)
  const [quote, setQuote] = useState<PreparedVisual | null>(null)
  const [prompt, setPrompt] = useState('')

  // Start from the format's default generator once the catalog loads.
  useEffect(() => {
    if (!catalog || options) return
    const key = catalog.defaults[post.format] ?? offered[0]?.key
    setOptions(defaultOptions(offered.find((g) => g.key === key) ?? offered[0], post))
  }, [catalog, offered, options, post])

  const generator = offered.find((g) => g.key === options?.generator)
  const generating = post.visual_status === 'generating'
  const references = post.references ?? []
  const refresh = () => {
    onChanged()
    qc.invalidateQueries({ queryKey: ['visual-budget'] })
  }

  const prepare = useMutation({
    mutationFn: () => prepareVisual(post.id, options!),
    onSuccess: (result) => { setQuote(result); setPrompt(result.prompt) },
    onError: (error) => toast.error(apiMessage(error, 'Could not prepare the visual')),
  })
  const confirm = useMutation({
    mutationFn: () => confirmVisual(post.id, quote!.generation_id, prompt),
    onSuccess: (result) => { setQuote(null); refresh(); toast.success(`Rendering. ${usd(result.usd)} reserved.`) },
    onError: (error) => { toast.error(apiMessage(error, 'Could not start the visual')); qc.invalidateQueries({ queryKey: ['visual-budget'] }) },
  })
  const discard = () => {
    if (quote) discardVisual(post.id, quote.generation_id).catch(() => undefined)
    setQuote(null)
  }
  const cancel = useMutation({
    mutationFn: () => cancelVisual(post.id),
    onSuccess: () => { refresh(); toast.success('Cancelled and refunded') },
    onError: (error) => toast.error(apiMessage(error, 'Could not cancel')),
  })
  const addRefs = useMutation({
    mutationFn: (files: File[]) => addPostReferences(post.id, files),
    onSuccess: () => { onChanged(); toast.success('References added') },
    onError: (error) => toast.error(apiMessage(error, 'Could not add the references')),
  })
  const removeRef = useMutation({
    mutationFn: (name: string) => removePostReference(post.id, name),
    onSuccess: onChanged,
    onError: () => toast.error('Could not remove the reference'),
  })

  if (!options || !catalog) return <div className="rounded-lg border border-border p-4 text-sm text-muted-foreground">Loading generators…</div>
  const set = (patch: Partial<VisualOptions>) => { setOptions({ ...options, ...patch }); if (quote) discard() }
  const pickGenerator = (key: string) => { setOptions(defaultOptions(offered.find((g) => g.key === key), post)); if (quote) discard() }
  const imageRefs = references.filter((r) => !isVideoFile(r)).length
  const videoRefs = references.length - imageRefs
  const missingStart = generator?.needs_start_image && !(options.use_current_visual && post.visual) && imageRefs === 0
  const missingRefs = generator?.needs_reference && references.length === 0

  return (
    <div className="rounded-lg border border-border p-4 space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-sm font-semibold">
          {generator?.kind === 'video' ? <Film size={15} className="text-primary" /> : <ImageIcon size={15} className="text-primary" />} Visual
        </div>
        {budget && (
          <span className="flex items-center gap-1 text-[11px] text-muted-foreground" title="Monthly Higgsfield budget">
            <Wallet size={12} /> {usd(budget.spent)} of {usd(budget.monthly_limit)} used this month
          </span>
        )}
      </div>

      {/* Current output */}
      {generating ? (
        <div className="flex items-center gap-2 rounded-md bg-muted/50 p-3 text-sm">
          <Loader2 size={15} className="animate-spin text-primary" />
          <span className="flex-1">Rendering with Higgsfield. You can leave this page.</span>
          <button onClick={() => cancel.mutate()} disabled={cancel.isPending} className="text-xs text-muted-foreground hover:text-destructive disabled:opacity-50">Cancel</button>
        </div>
      ) : (
        <>
          {post.video && (
            <video src={fileUrl('social_posts', post.id, post.video)} controls muted loop playsInline className="max-h-72 w-full rounded-md border border-border bg-black" />
          )}
          {post.visual && (
            <a href={fileUrl('social_posts', post.id, post.visual)} target="_blank" rel="noopener noreferrer" className="block overflow-hidden rounded-md border border-border">
              <img src={fileUrl('social_posts', post.id, post.visual, '480x0')} alt="Current visual" className="max-h-56 w-full object-cover" />
            </a>
          )}
        </>
      )}
      {post.visual_status === 'failed' && post.visual_error && (
        <p className="rounded-md border border-destructive/40 bg-destructive/10 p-2.5 text-xs text-destructive">{post.visual_error}</p>
      )}

      {/* Generator and options */}
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <label className="block text-xs font-medium text-muted-foreground mb-1">Generator for this {post.format}</label>
          <select value={options.generator} onChange={(e) => pickGenerator(e.target.value)} disabled={generating} className={field}>
            {(['image', 'video'] as const).map((kind) => {
              const list = offered.filter((g) => g.kind === kind)
              return list.length ? (
                <optgroup key={kind} label={kind === 'image' ? 'Images' : 'Video'}>
                  {list.map((g) => <option key={g.key} value={g.key}>{g.label}</option>)}
                </optgroup>
              ) : null
            })}
          </select>
          {generator && <p className="mt-1 text-[11px] text-muted-foreground">{generator.description}</p>}
        </div>

        {generator?.tiers && (
          <div className="sm:col-span-2 flex gap-2">
            {([['draft', 'Draft', 'Medium quality, 1k. Cheapest; use it to agree the idea.'], ['final', 'Final', 'High quality, 2k. For the approved concept.']] as const).map(([key, label, hint]) => (
              <button
                key={key}
                onClick={() => set({ tier: key })}
                disabled={generating}
                className={`flex-1 rounded-md border px-3 py-2 text-left transition-colors ${options.tier === key ? 'border-primary bg-primary/10' : 'border-border hover:bg-muted/50'}`}
              >
                <div className="text-sm font-medium">{label}</div>
                <div className="text-[11px] text-muted-foreground">{hint}</div>
              </button>
            ))}
          </div>
        )}
        {generator?.durations && (
          <div>
            <label className="block text-xs font-medium text-muted-foreground mb-1">Length</label>
            <select value={options.duration} onChange={(e) => set({ duration: Number(e.target.value) })} disabled={generating} className={field}>
              {generator.durations.map((d) => <option key={d} value={d}>{d} seconds</option>)}
            </select>
          </div>
        )}
        {generator?.resolutions && (
          <div>
            <label className="block text-xs font-medium text-muted-foreground mb-1">Resolution</label>
            <select value={options.resolution} onChange={(e) => set({ resolution: e.target.value })} disabled={generating} className={field}>
              {generator.resolutions.map((r) => <option key={r} value={r}>{r}{r === '480p' ? ' (cheapest)' : ''}</option>)}
            </select>
          </div>
        )}
        {generator?.audio && (
          <label className="flex items-center gap-2 text-xs text-muted-foreground sm:col-span-2">
            <input type="checkbox" checked={!!options.audio} onChange={(e) => set({ audio: e.target.checked })} disabled={generating} />
            Generate sound (off is cheaper)
          </label>
        )}
      </div>

      {/* References */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <div className="text-xs font-medium text-muted-foreground">
            References for this post {references.length > 0 && `· ${imageRefs} image${imageRefs === 1 ? '' : 's'}${videoRefs ? `, ${videoRefs} video${videoRefs === 1 ? '' : 's'}` : ''}`}
          </div>
          <button onClick={() => fileInput.current?.click()} disabled={addRefs.isPending || generating} className="flex items-center gap-1 text-xs font-medium text-primary hover:underline disabled:opacity-50">
            <ImagePlus size={12} /> {addRefs.isPending ? 'Uploading…' : 'Add images or videos'}
          </button>
          <input
            ref={fileInput}
            type="file"
            hidden
            multiple
            accept="image/png,image/jpeg,image/webp,video/mp4"
            onChange={(e) => { const files = [...(e.target.files ?? [])]; e.target.value = ''; if (files.length) addRefs.mutate(files) }}
          />
        </div>
        {references.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {references.map((name) => (
              <div key={name} className="group relative h-16 w-16 overflow-hidden rounded-md border border-border bg-muted">
                {isVideoFile(name)
                  ? <div className="flex h-full w-full items-center justify-center"><Film size={18} className="text-muted-foreground" /></div>
                  : <img src={fileUrl('social_posts', post.id, name, '200x0')} alt="" className="h-full w-full object-cover" />}
                <button
                  onClick={() => removeRef.mutate(name)}
                  aria-label="Remove reference"
                  className="absolute right-0.5 top-0.5 hidden rounded-full bg-black/70 p-0.5 text-white group-hover:block"
                >
                  <X size={10} />
                </button>
              </div>
            ))}
          </div>
        )}
        {post.visual && generator && (generator.max_images > 0 || generator.needs_start_image) && (
          <label className="flex items-center gap-2 text-xs text-muted-foreground">
            <input type="checkbox" checked={options.use_current_visual} onChange={(e) => set({ use_current_visual: e.target.checked })} disabled={generating} />
            {generator.needs_start_image ? 'Animate the current visual (start frame)' : 'Use the current visual as a starting point'}
          </label>
        )}
        {generator && !generator.needs_start_image && generator.max_images > 0 && (
          <label className="flex items-center gap-2 text-xs text-muted-foreground">
            <input type="checkbox" checked={options.use_brand_references} onChange={(e) => set({ use_brand_references: e.target.checked })} disabled={generating} />
            Include the brand reference library
          </label>
        )}
        {missingStart && <p className="text-xs text-destructive">This generator needs a start frame: generate an image first, or add a reference image.</p>}
        {missingRefs && <p className="text-xs text-destructive">Add at least one reference image or video for this generator.</p>}
      </div>

      {/* Quote, then spend */}
      {quote ? (
        <div className="rounded-md border border-primary/40 bg-primary/5 p-3 space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="text-2xl font-bold tabular-nums">{usd(quote.usd)}</div>
              <div className="text-[11px] text-muted-foreground">
                Exact Higgsfield price for this request · {usd(quote.budget.remaining)} left of {usd(quote.budget.monthly_limit)} this month
              </div>
            </div>
            <div className="text-right text-[11px] text-muted-foreground">
              {quote.references.images} image ref{quote.references.images === 1 ? '' : 's'}{quote.references.videos ? `, ${quote.references.videos} video` : ''}
              {quote.has_start_image && <div>start frame attached</div>}
            </div>
          </div>
          {quote.summary && <p className="text-sm">{quote.summary}</p>}
          <div>
            <label className="block text-[11px] font-medium text-muted-foreground mb-1">Prompt (edit before generating; an edit is priced again)</label>
            <textarea value={prompt} onChange={(e) => setPrompt(e.target.value)} rows={5} className={`${field} resize-y text-xs`} />
          </div>
          {(quote.usd > quote.budget.max_request || quote.usd > quote.budget.remaining) && (
            <p className="text-xs text-destructive">This is over your spending limit. Pick a cheaper option or ask an admin to raise the limit.</p>
          )}
          <div className="flex justify-end gap-2">
            <button onClick={discard} className="px-3 py-2 text-sm text-muted-foreground hover:text-foreground">Discard</button>
            <button onClick={() => confirm.mutate()} disabled={confirm.isPending || !prompt.trim()} className="button-primary rounded-md px-4 py-2 text-sm font-semibold disabled:opacity-50">
              {confirm.isPending ? 'Starting…' : `Generate for ${usd(quote.usd)}`}
            </button>
          </div>
        </div>
      ) : (
        <div className="flex gap-2">
          <input
            value={options.instruction}
            onChange={(e) => setOptions({ ...options, instruction: e.target.value })}
            placeholder="Optional direction, e.g. kiosk on a dark showroom floor, warm rim light"
            className={`${field} flex-1`}
            disabled={generating}
          />
          <button
            onClick={() => prepare.mutate()}
            disabled={generating || prepare.isPending || missingStart || missingRefs}
            className="button-secondary shrink-0 rounded-md px-3 py-2 text-sm font-medium disabled:opacity-50"
          >
            {prepare.isPending ? 'Pricing…' : 'Get price'}
          </button>
        </div>
      )}
      {post.status === 'approved' && <p className="text-[11px] text-muted-foreground">A new visual sends this post back for approval.</p>}
      {post.visual_prompt && !quote && (
        <details className="text-xs text-muted-foreground">
          <summary className="cursor-pointer select-none">Last prompt sent</summary>
          <p className="mt-2 whitespace-pre-wrap leading-relaxed">{post.visual_prompt}</p>
        </details>
      )}
    </div>
  )
}
