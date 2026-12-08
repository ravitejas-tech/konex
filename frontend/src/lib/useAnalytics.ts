import { useEffect, useRef } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  getAnalyticsConnectUrl,
  getAnalyticsStatus,
  listAnalyticsPosts,
  startAnalyticsSync,
  type AnalyticsPlatform,
  type AnalyticsPost,
  type AnalyticsStatus,
} from '../api/analytics'

const POSTS_KEY = ['analytics-posts']
const STATUS_KEY = ['analytics-status']
const POLL_MS = 5000

export const useAnalyticsPosts = () =>
  useQuery<AnalyticsPost[]>({ queryKey: POSTS_KEY, queryFn: listAnalyticsPosts })

/** Polls while a sync runs, and reloads the posts when the run ends. */
export const useAnalyticsStatus = () => {
  const queryClient = useQueryClient()
  const query = useQuery<AnalyticsStatus>({
    queryKey: STATUS_KEY,
    queryFn: getAnalyticsStatus,
    refetchInterval: (q) => (q.state.data?.running ? POLL_MS : false),
  })
  const wasRunning = useRef(false)
  const running = query.data?.running ?? false
  useEffect(() => {
    if (wasRunning.current && !running) queryClient.invalidateQueries({ queryKey: POSTS_KEY })
    wasRunning.current = running
  }, [running, queryClient])
  return query
}

export const useStartAnalyticsSync = () => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: startAnalyticsSync,
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: STATUS_KEY })
      queryClient.invalidateQueries({ queryKey: POSTS_KEY })
    },
  })
}

export const useConnectAnalytics = () =>
  useMutation<string, unknown, AnalyticsPlatform>({
    mutationFn: getAnalyticsConnectUrl,
    onSuccess: (url) => {
      window.location.href = url
    },
  })
