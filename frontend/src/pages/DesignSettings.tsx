import { useMemo, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ImagePlus, Palette, Trash2 } from 'lucide-react'
import toast from 'react-hot-toast'
import {
  deleteBrandAsset, fileUrl, getDesignSettings, listBrandAssets, updateBrandAsset, updateDesignSettings, uploadBrandAsset,
} from '../api/design'
import { apiMessage } from '../lib/apiMessage'
import { confirmToast } from '../lib/confirmToast'
import { useAuthStore } from '../store/auth'

// Must match maxReferenceImages in the backend.
const REFERENCES_SENT = 4

/** Colour tokens from the DESIGN.md front matter, e.g. `  ember: "#ee6d11"` under `colors:`. */
function parseColors(markdown: string): { name: string; hex: string }[] {
  const block = /^colors:\n((?:[ \t]+.*\n)+)/m.exec(markdown)?.[1] ?? ''
  return [...block.matchAll(/^[ \t]+([\w-]+):\s*"?(#[0-9a-fA-F]{3,8})"?/gm)].map((m) => ({ name: m[1], hex: m[2] }))
}

function parseFont(markdown: string): string | null {
  return /fontFamily:\s*"([^",]+)/.exec(markdown)?.[1] ?? null
}

export default function DesignSettings() {
  return (
    <div className="max-w-6xl space-y-8">
      <div>
        <h1 className="text-2xl font-bold">Design</h1>
        <p className="text-sm text-muted-foreground mt-0.5">
          The design system and brand images every AI-generated visual is created from.
        </p>
      </div>
      <DesignSystemSection />
      <BrandReferencesSection />
    </div>
  )
}

function DesignSystemSection() {
  const qc = useQueryClient()
  const username = useAuthStore((s) => s.user?.username ?? '')
  const { data: settings, isLoading, isError } = useQuery({ queryKey: ['design-settings'], queryFn: getDesignSettings })
  const [draft, setDraft] = useState<string | null>(null)
  const value = draft ?? settings?.design_md ?? ''
  const colors = useMemo(() => parseColors(value), [value])
  const font = useMemo(() => parseFont(value), [value])

  const save = useMutation({
    mutationFn: () => updateDesignSettings(settings!.id, value, username),
    onSuccess: () => {
      setDraft(null)
      qc.invalidateQueries({ queryKey: ['design-settings'] })
      toast.success('Design system saved')
    },
    onError: (error) => toast.error(apiMessage(error, 'Could not save the design system')),
  })

  if (isLoading) return <div className="py-10 text-sm text-muted-foreground">Loading…</div>
  if (isError || !settings) return <div role="alert" className="surface py-10 text-center text-sm text-destructive">The design system could not be loaded.</div>
  const dirty = draft !== null && draft !== settings.design_md

  return (
    <section className="surface p-6 space-y-5">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="flex items-center gap-2 text-base font-semibold"><Palette size={16} /> Design system</h2>
          <p className="text-xs text-muted-foreground mt-0.5">
            DESIGN.md: colours, type, shapes and rules. Claude reads all of it when it writes a visual brief.
            {settings.updated_by && ` Last saved by ${settings.updated_by}.`}
          </p>
        </div>
      </div>

      {colors.length > 0 && (
        <div>
          <div className="text-xs font-medium text-muted-foreground mb-2">Palette</div>
          <div className="grid grid-cols-4 gap-2 sm:grid-cols-8">
            {colors.map((c) => (
              <div key={c.name} className="overflow-hidden rounded-lg border border-border">
                <div className="h-12" style={{ backgroundColor: c.hex }} />
                <div className="px-2 py-1.5">
                  <div className="truncate text-[11px] font-medium">{c.name}</div>
                  <div className="text-[10px] uppercase text-muted-foreground">{c.hex}</div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
      {font && (
        <div className="text-xs text-muted-foreground">Typeface: <span className="font-medium text-foreground">{font}</span></div>
      )}

      <div>
        <textarea
          value={value}
          onChange={(e) => setDraft(e.target.value)}
          spellCheck={false}
          rows={24}
          aria-label="DESIGN.md"
          className="w-full rounded-md border border-border bg-background px-3 py-2 font-mono text-xs leading-relaxed focus:outline-none focus:ring-1 focus:ring-primary resize-y"
        />
        <div className="mt-2 flex items-center justify-between">
          <span className="text-xs text-muted-foreground">{dirty ? 'Unsaved changes' : `${value.length.toLocaleString()} characters`}</span>
          <div className="flex gap-2">
            {dirty && <button onClick={() => setDraft(null)} className="px-3 py-2 text-sm text-muted-foreground hover:text-foreground">Discard</button>}
            <button onClick={() => save.mutate()} disabled={!dirty || save.isPending} className="button-primary rounded-md px-4 py-2 text-sm font-medium disabled:opacity-50">
              {save.isPending ? 'Saving…' : 'Save'}
            </button>
          </div>
        </div>
      </div>
    </section>
  )
}

function BrandReferencesSection() {
  const qc = useQueryClient()
  const input = useRef<HTMLInputElement>(null)
  const { data: assets = [], isLoading } = useQuery({ queryKey: ['brand-assets'], queryFn: listBrandAssets })
  const refresh = () => qc.invalidateQueries({ queryKey: ['brand-assets'] })
  const sentIds = new Set(assets.filter((a) => a.is_active).slice(0, REFERENCES_SENT).map((a) => a.id))

  const upload = useMutation({
    mutationFn: async (files: File[]) => {
      const start = assets.reduce((max, a) => Math.max(max, a.sort_order), 0) + 10
      for (const [i, file] of files.entries()) await uploadBrandAsset(file, start + i * 10)
      return files.length
    },
    onSuccess: (count) => { refresh(); toast.success(`Added ${count} image${count === 1 ? '' : 's'}`) },
    onError: (error) => { refresh(); toast.error(apiMessage(error, 'Could not upload the image')) },
  })
  const toggle = useMutation({
    mutationFn: ({ id, is_active }: { id: string; is_active: boolean }) => updateBrandAsset(id, { is_active }),
    onSuccess: refresh,
    onError: () => toast.error('Could not update the image'),
  })
  const remove = useMutation({
    mutationFn: deleteBrandAsset,
    onSuccess: () => { refresh(); toast.success('Image removed') },
    onError: () => toast.error('Could not remove the image'),
  })

  return (
    <section className="surface p-6 space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="flex items-center gap-2 text-base font-semibold"><ImagePlus size={16} /> Brand reference images</h2>
          <p className="text-xs text-muted-foreground mt-0.5 max-w-2xl">
            Real photos and renders of your products, spaces and studio. The first {REFERENCES_SENT} images marked as references are sent with every visual request, so Higgsfield matches their look.
            Use images you have the rights to; avoid client logos.
          </p>
        </div>
        <button onClick={() => input.current?.click()} disabled={upload.isPending} className="button-primary flex items-center gap-2 rounded-md px-3 py-2 text-sm font-medium disabled:opacity-50">
          <ImagePlus size={14} /> {upload.isPending ? 'Uploading…' : 'Add images'}
        </button>
        <input
          ref={input}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          multiple
          hidden
          onChange={(e) => {
            const files = [...(e.target.files ?? [])]
            e.target.value = ''
            if (files.length) upload.mutate(files)
          }}
        />
      </div>

      {isLoading ? (
        <div className="text-sm text-muted-foreground">Loading…</div>
      ) : assets.length === 0 ? (
        <button onClick={() => input.current?.click()} className="w-full rounded-lg border border-dashed border-border py-12 text-center text-sm text-muted-foreground hover:bg-muted/40">
          No reference images yet. Add PNG, JPEG or WebP files up to 15 MB.
        </button>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {assets.map((asset) => (
            <div key={asset.id} className={`overflow-hidden rounded-lg border ${sentIds.has(asset.id) ? 'border-primary/60' : 'border-border'} ${asset.is_active ? '' : 'opacity-60'}`}>
              <div className="relative aspect-[4/3] bg-muted">
                <img src={fileUrl('brand_assets', asset.id, asset.image, '400x0')} alt={asset.name} className="h-full w-full object-cover" loading="lazy" />
                {sentIds.has(asset.id) && <span className="absolute left-2 top-2 rounded-full bg-primary px-2 py-0.5 text-[10px] font-semibold text-primary-foreground">Sent with requests</span>}
              </div>
              <div className="flex items-center justify-between gap-2 p-3">
                <div className="min-w-0">
                  <div className="truncate text-sm font-medium">{asset.name}</div>
                  <label className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground cursor-pointer">
                    <input type="checkbox" checked={asset.is_active} onChange={() => toggle.mutate({ id: asset.id, is_active: !asset.is_active })} />
                    Use as reference
                  </label>
                </div>
                <button
                  aria-label={`Remove ${asset.name}`}
                  onClick={() => confirmToast({ message: `Remove "${asset.name}"?`, onConfirm: () => remove.mutate(asset.id) })}
                  className="text-muted-foreground hover:text-destructive"
                >
                  <Trash2 size={14} />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  )
}
