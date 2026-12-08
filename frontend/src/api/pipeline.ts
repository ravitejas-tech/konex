import api from './client'
import type { AxiosRequestConfig } from 'axios'

/**
 * Pipeline requests are served by the api Edge Function's custom routes, not the legacy
 * Python service. Keep the route transport here so pages don't own API paths.
 */
const pipelineApi = {
  get: <T = any>(path: string, config?: AxiosRequestConfig) => api.get<T>(path, config),
  post: <T = any>(path: string, body?: unknown, config?: AxiosRequestConfig) => api.post<T>(path, body, config),
  patch: <T = any>(path: string, body?: unknown, config?: AxiosRequestConfig) => api.patch<T>(path, body, config),
  delete: <T = any>(path: string, config?: AxiosRequestConfig) => api.delete<T>(path, config),
}

export default pipelineApi
