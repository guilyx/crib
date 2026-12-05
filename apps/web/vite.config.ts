import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// Dev server proxies API + data requests to the local CRIB backend (uv run crib-api → :8787).
// changeOrigin stays off: the backend refuses writes whose Origin is not the Host they were sent to
// (CSRF guard), so the proxy must pass the browser's Host (localhost:5173, <lan-ip>:5173) through.
const backend = { target: 'http://localhost:8787', changeOrigin: false }

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    proxy: {
      '/api': backend,
      '/data': backend,
    },
  },
  // heavy features (path tracer, splats, exporters, capture, demo) are lazy chunks; the entry stays under this
  build: { chunkSizeWarningLimit: 900 },
})
