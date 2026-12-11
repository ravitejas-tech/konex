import axios from 'axios'
import { functionsBaseUrl, functionsRegion, supabase } from '../lib/supabase'
import { useAuthStore } from '../store/auth'

const api = axios.create({
  baseURL: functionsBaseUrl,
})

api.interceptors.request.use(async (config) => {
  config.params = { ...config.params, forceFunctionRegion: functionsRegion }
  const { data } = await supabase.auth.getSession()
  const token = data.session?.access_token
  if (token) {
    config.headers.Authorization = `Bearer ${token}`
  }
  return config
})

api.interceptors.response.use(
  (res) => res,
  (err) => {
    if (err.response?.status === 401) {
      useAuthStore.getState().logout()
      window.location.href = '/login'
    }
    return Promise.reject(err)
  },
)

export default api
