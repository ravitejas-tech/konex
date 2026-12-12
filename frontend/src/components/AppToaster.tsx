import { Toaster } from 'react-hot-toast'

export default function AppToaster() {
  return (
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
  )
}
