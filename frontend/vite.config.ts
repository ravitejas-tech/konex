import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_')
  const pocketBaseUrl = env.VITE_POCKETBASE_URL || 'http://localhost:8090'

  return {
    plugins: [react()],
    server: {
      port: 5180,
      host: '0.0.0.0',
      allowedHosts: true,
      proxy: {
        '/api': {
          target: pocketBaseUrl,
          changeOrigin: true,
        },
      },
    },
  }
})
