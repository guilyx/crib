// crib's MCP server. Agents connect over stdio (the default) or HTTP (--http [port]); projects live
// on the crib server (CRIB_URL, default http://localhost:8787), and open tabs see edits live.
//   node dist-mcp/crib-mcp.mjs                      stdio
//   node dist-mcp/crib-mcp.mjs --http 8788          http://127.0.0.1:8788/mcp
import { setLang } from '../lib/i18n'
import { mcp } from './protocol'
import { projects, server } from './projects'
import { http, stdio } from './transports'

const argv = process.argv.slice(2)
const opt = (name: string) => {
  const i = argv.indexOf(`--${name}`)
  return i < 0 ? undefined : argv[i + 1]?.startsWith('--') ? '' : (argv[i + 1] ?? '')
}
if (argv.includes('--help') || argv.includes('-h')) {
  console.error('crib MCP server\n  --http [port]   serve http://127.0.0.1:<port>/mcp (default 8788) instead of stdio\n  --host <addr>   listen beyond this machine (needs CRIB_MCP_TOKEN)\n  --crib <url>    the crib server (CRIB_URL, default http://localhost:8787)\nEnv: CRIB_MCP_TOKEN (bearer token), CRIB_MCP_ORIGINS (extra web origins allowed, comma-separated),\n     CRIB_APP_URL (where people open crib, if not the crib server, e.g. http://localhost:5173 in development)')
  process.exit(0)
}

setLang('en') // names, categories and messages for the agent
const base = (opt('crib') || process.env.CRIB_URL || 'http://localhost:8787').replace(/\/+$/, '')
const app = (process.env.CRIB_APP_URL || base).replace(/\/+$/, '')
const handle = mcp(projects(server(base, app)), { name: 'crib', version: '1.1.0' })

if (opt('http') !== undefined) {
  const port = Number(opt('http')) || 8788, host = opt('host') || '127.0.0.1'
  try {
    await http(handle, { port, host, token: process.env.CRIB_MCP_TOKEN || undefined, origins: process.env.CRIB_MCP_ORIGINS?.split(',').map((s) => s.trim()).filter(Boolean) })
    console.error(`crib MCP: http://${host.includes(':') ? `[${host}]` : host}:${port}/mcp, projects on ${base}`)
  } catch (e) {
    console.error(`crib MCP: ${(e as Error).message}`)
    process.exit(1)
  }
} else {
  // the client owns the process: when it closes stdin, we are done (live connections would keep us up)
  stdio(handle).on('close', () => process.exit(0))
  console.error(`crib MCP on stdio, projects on ${base}`)
}
