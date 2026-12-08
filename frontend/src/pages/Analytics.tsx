import { useEffect } from 'react'
import { useSearchParams } from 'react-router-dom'
import toast from 'react-hot-toast'
import { isAxiosError } from 'axios'
import type { AnalyticsPlatformStatus } from '../api/analytics'
import { useAnalyticsPosts, useAnalyticsStatus, useConnectAnalytics, useStartAnalyticsSync } from '../lib/useAnalytics'
import { useAuthStore } from '../store/auth'
import { formatDateTime } from '../utils/date'
import AnalyticsPostList, { PLATFORM_NAMES, PlatformIcon } from '../components/AnalyticsPostList'
import AnalyticsPostDetail from '../components/AnalyticsPostDetail'
import AnalyticsMonthSummary from '../components/AnalyticsMonthSummary'

const OAUTH_PARAMS = ['instagram_connected', 'instagram_error', 'youtube_connected', 'youtube_error']
// Keys are the error codes the backend OAuth callback puts in the redirect URL.
const OAUTH_ERRORS: Record<string, string> = {
  oauth_denied: 'Access was not granted.',
  missing_params: 'The sign-in response was incomplete. Try again.',
  invalid_state: 'The sign-in link expired. Try again.',
  token_exchange_failed: 'Could not get access from the platform. Try again.',
  profile_failed: 'Could not read the account profile. Try again.',
  no_channel: 'This Google account has no YouTube channel.',
  save_failed: 'Could not save the connection. Try again.',
  sync_running: 'A sync is running. Try again in a few minutes.',
}

function ConnectionRow({ p, isAdmin }: { p: AnalyticsPlatformStatus; isAdmin: boolean }) {
  const connect = useConnectAnalytics()
  const name = PLATFORM_NAMES[p.platform]
  let action: React.ReactNode = null
  if (!p.configured) action = <span className="text-xs text-muted-foreground">Not configured on the server</span>
  else if (!p.connected || p.reconnect_required) {
    action = isAdmin ? (
      <button
        onClick={() => connect.mutate(p.platform)}
        disabled={connect.isPending}
        className="button-primary rounded-lg px-3 py-1.5 text-xs font-medium disabled:opacity-60"
      >
        {p.reconnect_required ? 'Reconnect' : 'Connect'} {name}
      </button>
    ) : (
      <span className="text-xs text-muted-foreground">Ask an admin to connect</span>
    )
  }
  return (
    <div className="flex flex-wrap items-center gap-3 py-2">
      <span className="text-muted-foreground"><PlatformIcon platform={p.platform} /></span>
      <div className="min-w-0 flex-1">
        <div className="text-sm font-medium">{p.account_name || name}</div>
        {p.last_synced_at && (
          <div className="text-xs text-muted-foreground">Last synced {formatDateTime(p.last_synced_at)}</div>
        )}
        {p.last_sync_error && <div className="text-xs text-destructive">{p.last_sync_error}</div>}
      </div>
      {action}
    </div>
  )
}

export default function Analytics() {
  const isAdmin = useAuthStore((s) => s.user?.role === 'admin')
  const [searchParams, setSearchParams] = useSearchParams()
  const postsQuery = useAnalyticsPosts()
  const statusQuery = useAnalyticsStatus()
  const sync = useStartAnalyticsSync()

  useEffect(() => {
    if (!OAUTH_PARAMS.some((k) => searchParams.has(k))) return
    for (const platform of ['instagram', 'youtube'] as const) {
      if (searchParams.has(`${platform}_connected`)) toast.success(`${PLATFORM_NAMES[platform]} connected`, { id: `${platform}-oauth` })
      const error = searchParams.get(`${platform}_error`)
      if (error) toast.error(`${PLATFORM_NAMES[platform]}: ${OAUTH_ERRORS[error] ?? error}`, { id: `${platform}-oauth` })
    }
    const next = new URLSearchParams(searchParams)
    OAUTH_PARAMS.forEach((k) => next.delete(k))
    setSearchParams(next, { replace: true })
  }, [searchParams, setSearchParams])

  // listAnalyticsPosts already sorts newest first.
  const posts = postsQuery.data ?? []
  const requestedId = searchParams.get('post')
  const selected = posts.find((p) => p.id === requestedId)
  const active = selected ?? posts[0]
  // Below md the list shows until the user picks a post, so only an explicit valid id opens the detail.
  const mobileDetail = Boolean(selected)

  const select = (id: string) => {
    const next = new URLSearchParams(searchParams)
    next.set('post', id)
    setSearchParams(next)
  }
  const clearSelection = () => {
    const next = new URLSearchParams(searchParams)
    next.delete('post')
    setSearchParams(next)
  }

  const startSync = () =>
    sync.mutate(undefined, {
      onError: (err) => {
        if (isAxiosError(err) && err.response?.status === 409) toast('A sync is already running.')
        else toast.error('Failed to start sync')
      },
    })

  const status = statusQuery.data
  const running = status?.running ?? false
  const anyConnected = status?.platforms.some((p) => p.connected) ?? false

  let emptyMessage = ''
  if (!anyConnected) emptyMessage = 'Connect Instagram or YouTube to see how your posts perform.'
  else if (running) emptyMessage = 'First sync running — this can take a few minutes.'
  else emptyMessage = 'No published posts found.'

  return (
    <div className="flex h-full flex-col">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">Analytics</h1>
        <button
          onClick={startSync}
          disabled={running || sync.isPending || !anyConnected}
          className="button-primary rounded-lg px-4 py-2 text-sm font-medium disabled:opacity-60"
        >
          {running ? 'Syncing…' : 'Sync now'}
        </button>
      </div>

      {posts.length > 0 && <AnalyticsMonthSummary posts={posts} />}

      {status && (
        <div className="surface mb-4 divide-y divide-border px-4">
          {status.platforms.map((p) => (
            <ConnectionRow key={p.platform} p={p} isAdmin={isAdmin} />
          ))}
        </div>
      )}

      {postsQuery.isLoading ? (
        <div className="py-8 text-center text-sm text-muted-foreground">Loading…</div>
      ) : postsQuery.isError ? (
        <div role="alert" className="surface py-12 text-center text-sm text-destructive">Failed to load posts.</div>
      ) : !active ? (
        <div className="surface py-12 text-center text-sm text-muted-foreground">{emptyMessage}</div>
      ) : (
        // ponytail: 15rem is the Layout top bar + page header + connections bar + bottom padding; the month summary sits above and scrolls the page. Revisit if Layout gets a bounded outlet.
        <div className="surface flex overflow-hidden md:h-[calc(100vh-15rem)] md:min-h-96">
          <div className={`${mobileDetail ? 'hidden' : 'block'} w-full md:block md:w-2/5 md:border-r md:border-border`}>
            <AnalyticsPostList posts={posts} selectedId={active.id} onSelect={select} />
          </div>
          <div className={`${mobileDetail ? 'block' : 'hidden'} min-w-0 flex-1 overflow-y-auto md:block`}>
            <AnalyticsPostDetail post={active} onBack={mobileDetail ? clearSelection : undefined} />
          </div>
        </div>
      )}
    </div>
  )
}
