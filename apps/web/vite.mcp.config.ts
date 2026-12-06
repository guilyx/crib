// The MCP server as one self-contained file for Node (pnpm build:mcp → dist-mcp/crib-mcp.mjs): the
// app's own modules (layout, styles, cad...) bundled, nothing to install beside it.
import { defineConfig } from 'vite'

export default defineConfig({
  publicDir: false,
  define: { 'process.env.NODE_ENV': '"production"' },
  ssr: { noExternal: true, target: 'node' },
  build: {
    ssr: 'src/mcp/main.ts',
    outDir: 'dist-mcp',
    target: 'node20',
    minify: false,
    emptyOutDir: true,
    rolldownOptions: { output: { entryFileNames: 'crib-mcp.mjs', banner: '#!/usr/bin/env node' } },
  },
})
