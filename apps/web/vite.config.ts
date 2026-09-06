import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// Dev server proxies API + data requests to the local CRIB backend (uv run crib-api → :8787)
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    proxy: {
      '/api': 'http://localhost:8787',
      '/data': 'http://localhost:8787',
    },
  },
  build: { chunkSizeWarningLimit: 2000 },
})
