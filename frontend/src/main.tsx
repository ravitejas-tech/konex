import React from 'react'
import ReactDOM from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { Toaster } from 'react-hot-toast'
import App from './App'
import './index.css'
import { captureInstallPrompt, registerServiceWorker } from './lib/install'
import { preventPageZoom } from './lib/zoom'

captureInstallPrompt()
registerServiceWorker()
preventPageZoom()

const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: 1, staleTime: 30_000, gcTime: 30 * 60_000 } },
})
for (const queryKey of [['accounts'], ['people'], ['templates', 'all']]) {
  queryClient.setQueryDefaults(queryKey, { staleTime: 5 * 60_000 })
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <QueryClientProvider client={queryClient}>
      <App />
      <Toaster
        position="top-center"
        toastOptions={{
          style: {
            fontFamily: 'Nunito, system-ui, sans-serif',
            fontWeight: 700,
            fontSize: '14px',
            background: '#FFFFFF',
            color: '#1E2A3B',
            borderRadius: '18px',
            boxShadow: '6px 8px 16px rgba(30,42,59,.12), -4px -4px 12px rgba(255,255,255,.9)',
          },
          success: { iconTheme: { primary: '#13796F', secondary: '#FFFFFF' } },
          error: { iconTheme: { primary: '#B0284E', secondary: '#FFFFFF' } },
        }}
      />
    </QueryClientProvider>
  </React.StrictMode>,
)
