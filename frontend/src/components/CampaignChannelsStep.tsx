import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import { updateRecord } from '../api/records'
import type { ChannelPlan, SocialPlatform } from '../api/campaignAI'
import type { Campaign } from '../types'

const PLATFORMS: { id: SocialPlatform; label: string; blurb: string; formats: string[] }[] = [
  { id: 'linkedin', label: 'LinkedIn', blurb: 'Professional and B2B: decision makers, thought leadership', formats: ['post', 'carousel', 'article', 'blog'] },
  { id: 'instagram', label: 'Instagram', blurb: 'Visual and brand: renders, reels, behind the scenes', formats: ['post', 'story', 'carousel', 'reel'] },
  { id: 'facebook', label: 'Facebook', blurb: 'Community and broader reach: events, conversational posts', formats: ['post', 'story', 'blog'] },
  { id: 'x', label: 'X', blurb: 'Short and timely: quick takes and threads', formats: ['post', 'thread'] },
]

const field = 'w-full rounded-md border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-primary'

export default function CampaignChannelsStep({ campaign, onGoToSuggestions }: { campaign: Campaign; onGoToSuggestions: () => void }) {
  const qc = useQueryClient()
  const suggestions = campaign.workflow?.suggestions
  // Saved choices win; otherwise start from what Claude suggested.
  const [channels, setChannels] = useState<ChannelPlan[]>(campaign.workflow?.channels ?? suggestions?.platforms ?? [])

  const save = useMutation({
    mutationFn: () => updateRecord('marketing_campaigns', campaign.id, { workflow: { ...campaign.workflow, channels } }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['campaign', String(campaign.id)] })
      toast.success('Channels saved')
    },
    onError: () => toast.error('Could not save channels'),
  })

  if (!suggestions) {
    return (
      <div className="space-y-3">
        <p className="text-sm text-muted-foreground">Generate timeline suggestions first so there is something to choose from.</p>
        <button onClick={onGoToSuggestions} className="button-secondary px-3 py-2 text-sm font-medium rounded-md">Go to timeline suggestions</button>
      </div>
    )
  }

  const find = (id: SocialPlatform) => channels.find((c) => c.platform === id)
  const toggle = (id: SocialPlatform) =>
    setChannels((current) => (find(id) ? current.filter((c) => c.platform !== id) : [...current, { platform: id, audience: '', angle: '', formats: ['post'] }]))
  const patch = (id: SocialPlatform, change: Partial<ChannelPlan>) =>
    setChannels((current) => current.map((c) => (c.platform === id ? { ...c, ...change } : c)))
  const toggleFormat = (channel: ChannelPlan, format: string) =>
    patch(channel.platform, {
      formats: channel.formats.includes(format) ? channel.formats.filter((f) => f !== format) : [...channel.formats, format],
    })

  const incomplete = channels.some((c) => !c.audience.trim() || !c.angle.trim() || c.formats.length === 0)
  const invalid = channels.length === 0 || incomplete

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        Each platform has its own audience, so every one you pick gets its own angle and formats. Content is created per platform from this.
      </p>

      {PLATFORMS.map((platform) => {
        const channel = find(platform.id)
        const suggested = suggestions.platforms.some((p) => p.platform === platform.id)
        return (
          <div key={platform.id} className={`rounded-md border p-4 ${channel ? 'border-primary/60' : 'border-border'}`}>
            <label className="flex items-start gap-3 cursor-pointer">
              <input type="checkbox" className="mt-1" checked={!!channel} onChange={() => toggle(platform.id)} />
              <span>
                <span className="text-sm font-semibold">{platform.label}</span>
                {suggested && <span className="ml-2 text-[11px] px-2 py-0.5 rounded-full bg-muted text-muted-foreground">suggested</span>}
                <span className="block text-xs text-muted-foreground">{platform.blurb}</span>
              </span>
            </label>

            {channel && (
              <div className="mt-4 space-y-3 pl-7">
                <div>
                  <label className="block text-xs font-medium text-muted-foreground mb-1">Audience on {platform.label}</label>
                  <input value={channel.audience} onChange={(e) => patch(platform.id, { audience: e.target.value })} className={field} />
                </div>
                <div>
                  <label className="block text-xs font-medium text-muted-foreground mb-1">Angle and tone</label>
                  <textarea value={channel.angle} onChange={(e) => patch(platform.id, { angle: e.target.value })} rows={3} className={`${field} resize-y`} />
                </div>
                <div>
                  <div className="text-xs font-medium text-muted-foreground mb-1">Formats</div>
                  <div className="flex flex-wrap gap-2">
                    {platform.formats.map((format) => (
                      <button
                        key={format}
                        type="button"
                        onClick={() => toggleFormat(channel, format)}
                        className={`text-xs px-3 py-1 rounded-full border transition-colors ${
                          channel.formats.includes(format) ? 'border-primary bg-primary/10 text-primary' : 'border-border text-muted-foreground hover:bg-muted'
                        }`}
                      >
                        {format}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        )
      })}

      <div className="flex items-center justify-between pt-2">
        <span className="text-xs text-muted-foreground">
          {channels.length === 0 ? 'Pick at least one platform.' : incomplete ? 'Fill in the audience, angle and a format for each platform.' : `${channels.length} platform${channels.length === 1 ? '' : 's'} selected`}
        </span>
        <button
          onClick={() => save.mutate()}
          disabled={invalid || save.isPending}
          className="button-primary px-4 py-2 text-sm font-medium rounded-md disabled:opacity-50"
        >
          {save.isPending ? 'Saving…' : 'Save channels'}
        </button>
      </div>
    </div>
  )
}
