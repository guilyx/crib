import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { createHash } from 'node:crypto'
import { readFileSync, readdirSync } from 'node:fs'

/** Offline support: sw.js with this build's files listed. The shell (the page, the entry chunk and
 *  what it imports statically, the CSS, the icons) must cache for the worker to install; the lazy
 *  chunks (3D view, path tracer, splats…) are cached alongside it, best effort, so a second visit
 *  works with no network at all. They come from the HTTP cache the first visit just filled. */
function serviceWorker(): Plugin {
  return {
    name: 'crib-sw',
    apply: 'build',
    generateBundle(_, bundle) {
      const shell = new Set<string>(['./'])
      const visit = (name: string) => {
        const c = bundle[name]
        if (!c || shell.has(`./${name}`)) return
        shell.add(`./${name}`)
        if (c.type === 'chunk') { c.imports.forEach(visit); c.viteMetadata?.importedCss.forEach((f) => shell.add(`./${f}`)) }
      }
      for (const [name, c] of Object.entries(bundle)) if (c.type === 'chunk' && c.isEntry) visit(name)
      for (const f of readdirSync('public')) shell.add(`./${f}`)
      const rest = Object.keys(bundle).map((f) => `./${f}`).filter((f) => !shell.has(f) && f !== './index.html' && !f.endsWith('.map')).sort()
      const version = createHash('sha1').update(Object.keys(bundle).sort().join()).digest('hex').slice(0, 12)
      const source = readFileSync('sw.js', 'utf8').replace('__VERSION__', version)
        .replace('__SHELL__', JSON.stringify([...shell].sort())).replace('__LAZY__', JSON.stringify(rest))
      this.emitFile({ type: 'asset', fileName: 'sw.js', source })
    },
  }
}

// Dev server proxies API + data requests to the local CRIB backend (uv run crib-api → :8787).
// changeOrigin stays off: the backend refuses writes whose Origin is not the Host they were sent to
// (CSRF guard), so the proxy must pass the browser's Host (localhost:5173, <lan-ip>:5173) through.
const backend = { target: 'http://localhost:8787', changeOrigin: false }

export default defineConfig({
  // CRIB_BASE=/crib/ for a static host that serves the app under a sub-path (GitHub Pages)
  base: process.env.CRIB_BASE ?? '/',
  plugins: [react(), tailwindcss(), serviceWorker()],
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
