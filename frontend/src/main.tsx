import React from 'react'
import { createRoot, hydrateRoot } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import App from './App'
import AppToaster from './components/AppToaster'
import './index.css'
import { captureInstallPrompt, registerServiceWorker } from './lib/install'
import { preventPageZoom } from './lib/zoom'
import { useAuthStore } from './store/auth'

captureInstallPrompt()
registerServiceWorker()
preventPageZoom()

const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: 1, staleTime: 30_000, gcTime: 30 * 60_000 } },
})
for (const queryKey of [['accounts'], ['people'], ['templates', 'all']]) {
  queryClient.setQueryDefaults(queryKey, { staleTime: 5 * 60_000 })
}

const tree = (
  <React.StrictMode>
    <QueryClientProvider client={queryClient}>
      <App />
      <AppToaster />
    </QueryClientProvider>
  </React.StrictMode>
)

const container = document.getElementById('root')!
const prerendered = container.dataset.prerendered === window.location.pathname && !useAuthStore.getState().isAuthenticated()

if (prerendered) {
  hydrateRoot(container, tree)
} else {
  container.replaceChildren()
  createRoot(container).render(tree)
}
