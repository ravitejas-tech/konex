import { useState, type ReactNode } from 'react'
import {
  Bookmark, Globe, Heart, ImageIcon, Loader2, MessageCircle, MoreHorizontal, Repeat2, Send, Share2, ThumbsUp, Upload, BarChart2,
} from 'lucide-react'
import { PLATFORM_STYLE, tint } from '../lib/platforms'

type Props = {
  platform: string
  format: string
  copy: string
  visualBrief?: string
  hashtags?: string
  visualUrl?: string
  videoUrl?: string
  generating?: boolean
}

// Where each platform folds a long caption behind "see more".
const FOLD: Record<string, number> = { linkedin: 210, facebook: 480, instagram: 125 }
const X_LIMIT = 280
const BRAND_NAME = 'Your brand'
const BRAND_HANDLE = '@yourbrand'
const BRAND_INITIALS = 'YB'

function Avatar({ size = 40 }: { size?: number }) {
  return (
    <div
      className="flex shrink-0 items-center justify-center rounded-full bg-foreground text-background font-bold"
      style={{ width: size, height: size, fontSize: size * 0.3 }}
    >
      {BRAND_INITIALS}
    </div>
  )
}

function Media({ props, aspect, rounded }: { props: Props; aspect: string; rounded?: boolean }) {
  const { platform, visualUrl, videoUrl, visualBrief, generating } = props
  const style = PLATFORM_STYLE[platform]
  const radius = rounded ? 'rounded-2xl border border-border overflow-hidden' : ''
  if (videoUrl && !generating) {
    return <div className={radius}><video src={videoUrl} poster={visualUrl} controls muted loop playsInline className="block w-full bg-black" /></div>
  }
  if (visualUrl && !generating) {
    return <div className={radius}><img src={visualUrl} alt={visualBrief || 'Post visual'} className={`block w-full ${aspect} object-cover`} /></div>
  }
  return (
    <div
      className={`flex flex-col items-center justify-center gap-2 px-6 text-center ${aspect} ${radius}`}
      style={{ background: `linear-gradient(135deg, ${tint(style.color, 22)}, ${tint(style.color, 6)})` }}
    >
      {generating ? <Loader2 size={22} className="animate-spin" style={{ color: style.color }} /> : <ImageIcon size={22} style={{ color: style.color }} />}
      <p className="text-xs text-muted-foreground max-w-sm">{generating ? 'Rendering the visual…' : visualBrief || 'No visual brief yet'}</p>
    </div>
  )
}

/** Copy with the platform's "see more" fold, and hashtags in the platform's link colour. */
function Caption({ platform, copy, hashtags, inline, className = '' }: {
  platform: string; copy: string; hashtags?: string; inline?: boolean; className?: string
}) {
  const [open, setOpen] = useState(false)
  const color = PLATFORM_STYLE[platform].color
  const fold = FOLD[platform]
  const folded = !open && fold !== undefined && copy.length > fold
  const shown = folded ? copy.slice(0, fold).trimEnd() : copy
  if (!copy) return <p className={`text-sm italic text-muted-foreground ${className}`}>No copy yet</p>
  return (
    <div className={`text-sm leading-relaxed whitespace-pre-wrap break-words ${className}`}>
      {inline && <span className="font-semibold mr-1">{BRAND_NAME}</span>}
      {shown}
      {folded && (
        <>
          {'… '}
          <button onClick={() => setOpen(true)} className="text-muted-foreground hover:underline">{platform === 'instagram' ? 'more' : '…see more'}</button>
        </>
      )}
      {!folded && hashtags && <span className="block mt-2 font-medium" style={{ color }}>{hashtags}</span>}
    </div>
  )
}

function ActionRow({ children }: { children: ReactNode }) {
  return <div className="flex items-center justify-around border-t border-border px-2 py-1 text-xs font-medium text-muted-foreground">{children}</div>
}
function Action({ icon: Icon, label }: { icon: typeof ThumbsUp; label: string }) {
  return <span className="flex items-center gap-1.5 rounded-md px-3 py-2"><Icon size={16} /> {label}</span>
}

function LinkedInPost(props: Props) {
  return (
    <>
      <div className="flex items-start gap-2 px-4 pt-3">
        <Avatar size={48} />
        <div className="min-w-0 flex-1">
          <div className="text-sm font-semibold leading-tight">{BRAND_NAME}</div>
          <div className="text-xs text-muted-foreground">1,204 followers</div>
          <div className="flex items-center gap-1 text-xs text-muted-foreground">Now · <Globe size={11} /></div>
        </div>
        <MoreHorizontal size={18} className="text-muted-foreground" />
      </div>
      <Caption platform="linkedin" copy={props.copy} hashtags={props.hashtags} className="px-4 py-3" />
      <Media props={props} aspect="aspect-[1.91/1]" />
      <ActionRow>
        <Action icon={ThumbsUp} label="Like" />
        <Action icon={MessageCircle} label="Comment" />
        <Action icon={Repeat2} label="Repost" />
        <Action icon={Send} label="Send" />
      </ActionRow>
    </>
  )
}

function FacebookPost(props: Props) {
  return (
    <>
      <div className="flex items-center gap-2 px-4 pt-3">
        <Avatar />
        <div className="min-w-0 flex-1">
          <div className="text-sm font-semibold leading-tight">{BRAND_NAME}</div>
          <div className="flex items-center gap-1 text-xs text-muted-foreground">Just now · <Globe size={11} /></div>
        </div>
        <MoreHorizontal size={18} className="text-muted-foreground" />
      </div>
      <Caption platform="facebook" copy={props.copy} hashtags={props.hashtags} className="px-4 py-3" />
      <Media props={props} aspect="aspect-[1.91/1]" />
      <ActionRow>
        <Action icon={ThumbsUp} label="Like" />
        <Action icon={MessageCircle} label="Comment" />
        <Action icon={Share2} label="Share" />
      </ActionRow>
    </>
  )
}

function InstagramPost(props: Props) {
  return (
    <>
      <div className="flex items-center gap-2 px-3 py-2.5">
        <div className="rounded-full p-[2px]" style={{ background: 'linear-gradient(45deg, #FEDA75, #FA7E1E, #D62976, #962FBF)' }}>
          <div className="rounded-full bg-card p-[2px]"><Avatar size={28} /></div>
        </div>
        <div className="min-w-0 flex-1 text-sm font-semibold">{BRAND_NAME}</div>
        <MoreHorizontal size={18} />
      </div>
      <Media props={props} aspect="aspect-square" />
      <div className="flex items-center gap-4 px-3 pt-3">
        <Heart size={22} /><MessageCircle size={22} /><Send size={22} />
        <Bookmark size={22} className="ml-auto" />
      </div>
      <div className="px-3 pt-2 text-sm font-semibold">128 likes</div>
      <Caption platform="instagram" copy={props.copy} hashtags={props.hashtags} inline className="px-3 pb-3 pt-1" />
    </>
  )
}

function XPost(props: Props) {
  const text = [props.copy, props.hashtags].filter(Boolean).join('\n\n')
  const over = text.length - X_LIMIT
  const hasMedia = Boolean(props.visualUrl || props.videoUrl || props.generating || props.visualBrief)
  return (
    <div className="flex gap-3 px-4 py-3">
      <Avatar />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1 text-sm">
          <span className="font-bold">{BRAND_NAME}</span>
          <span className="text-muted-foreground">{BRAND_HANDLE} · now</span>
          <MoreHorizontal size={16} className="ml-auto text-muted-foreground" />
        </div>
        <div className="text-sm leading-relaxed whitespace-pre-wrap break-words">
          {text ? (
            <>
              {text.slice(0, X_LIMIT)}
              {over > 0 && <span className="rounded bg-destructive/20 text-destructive">{text.slice(X_LIMIT)}</span>}
            </>
          ) : <span className="italic text-muted-foreground">No copy yet</span>}
        </div>
        {over > 0 && <p className="mt-1 text-xs text-destructive">{over} characters over the {X_LIMIT} limit. X will not let this be posted as is.</p>}
        {hasMedia && <div className="mt-3"><Media props={props} aspect="aspect-video" rounded /></div>}
        <div className="mt-3 flex items-center justify-between text-xs text-muted-foreground">
          <span className="flex items-center gap-1"><MessageCircle size={15} /> 4</span>
          <span className="flex items-center gap-1"><Repeat2 size={15} /> 12</span>
          <span className="flex items-center gap-1"><Heart size={15} /> 87</span>
          <span className="flex items-center gap-1"><BarChart2 size={15} /> 2.1K</span>
          <Upload size={15} />
        </div>
      </div>
    </div>
  )
}

/** How the post will look on its platform (layout, fold and media shape), so reviewers judge it in context. */
export default function PostPreview(props: Props) {
  const style = PLATFORM_STYLE[props.platform]
  const Body = { linkedin: LinkedInPost, facebook: FacebookPost, instagram: InstagramPost, x: XPost }[props.platform] ?? LinkedInPost
  return (
    <div className="space-y-2">
      <div className="mx-auto w-full max-w-[520px] overflow-hidden rounded-xl border border-border bg-card shadow-sm">
        <Body {...props} />
      </div>
      <p className="text-center text-[11px] text-muted-foreground">
        {style?.label} · {props.format} · approximate preview. Counts and handles are placeholders.
      </p>
    </div>
  )
}
