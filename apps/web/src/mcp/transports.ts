// How agents reach the server: stdio (Claude Desktop, Claude Code, Cursor and most agent SDKs start
// it as a subprocess) or Streamable HTTP at /mcp (an agent that connects by URL).
import { timingSafeEqual } from 'node:crypto'
import { createServer, type Server } from 'node:http'
import { createInterface } from 'node:readline'
import type { Readable, Writable } from 'node:stream'
import { VERSIONS } from './protocol'

type Handle = (body: unknown) => Promise<object | null>
const PARSE_ERROR = { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }

/** One JSON-RPC message per line in, one per line out. Nothing else may go to stdout. */
export function stdio(handle: Handle, input: Readable = process.stdin, output: Writable = process.stdout) {
  const write = (m: object) => output.write(`${JSON.stringify(m)}\n`)
  const lines = createInterface({ input })
  lines.on('line', (line) => {
    if (!line.trim()) return
    let msg: unknown
    try { msg = JSON.parse(line) } catch { write(PARSE_ERROR); return }
    void handle(msg).then((out) => { if (out) write(out) })
  })
  return lines
}

const LOOPBACK = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i
const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b))

export interface HttpOptions {
  port: number
  host?: string
  /** required when listening beyond this machine: agents then send `Authorization: Bearer <token>` */
  token?: string
  /** web origins (besides localhost) whose pages may call the server, or '*' */
  origins?: string[]
}

/** Streamable HTTP, stateless: each POST carries messages and gets the answers as JSON. A page on
 *  another site must not be able to drive it (DNS rebinding, cross-site requests): without a
 *  token, only loopback hosts and origins are served. */
export function http(handle: Handle, o: HttpOptions): Promise<Server> {
  const host = o.host ?? '127.0.0.1'
  if (!o.token && !LOOPBACK.test(host)) throw new Error(`listening on ${host} needs a token (CRIB_MCP_TOKEN): anyone on the network could edit your projects`)
  const allowed = (origin: string) => {
    if (o.origins?.includes('*') || o.origins?.includes(origin)) return true
    try { return LOOPBACK.test(new URL(origin).host) } catch { return false }
  }
  const server = createServer((req, res) => {
    const origin = req.headers.origin
    const cors = origin && allowed(origin) ? { 'access-control-allow-origin': origin, 'access-control-expose-headers': 'mcp-session-id', vary: 'origin' } : {}
    const send = (status: number, body?: object, headers: Record<string, string> = {}) => {
      res.writeHead(status, { ...cors, ...(body && { 'content-type': 'application/json' }), ...headers })
      res.end(body ? JSON.stringify(body) : undefined)
    }
    if (new URL(req.url ?? '/', 'http://x').pathname !== '/mcp') return send(404, { error: 'the MCP endpoint is /mcp' })
    if ((origin && !allowed(origin)) || (!o.token && !LOOPBACK.test(req.headers.host ?? ''))) return send(403, { error: 'origin or host not allowed' })
    if (req.method === 'OPTIONS') {
      return send(204, undefined, { 'access-control-allow-methods': 'POST, GET, DELETE, OPTIONS', 'access-control-max-age': '86400',
        'access-control-allow-headers': 'content-type, accept, authorization, mcp-protocol-version, mcp-session-id, last-event-id' })
    }
    if (o.token && !same(req.headers.authorization ?? '', `Bearer ${o.token}`)) return send(401, { error: 'unauthorized' }, { 'www-authenticate': 'Bearer' })
    // no server-initiated stream and no sessions: GET (an SSE stream) and DELETE (end session) are not offered
    if (req.method !== 'POST') return send(405, { error: 'POST JSON-RPC messages here' }, { allow: 'POST, OPTIONS' })
    const v = req.headers['mcp-protocol-version']
    if (typeof v === 'string' && !VERSIONS.includes(v)) return send(400, { error: `unsupported MCP-Protocol-Version: ${v}` })
    const chunks: Buffer[] = []
    let size = 0
    req.on('data', (c: Buffer) => { size += c.length; if (size > 4_000_000) req.destroy(); else chunks.push(c) })
    req.on('end', () => {
      let msg: unknown
      try { msg = JSON.parse(Buffer.concat(chunks).toString('utf8')) } catch { return send(400, PARSE_ERROR) }
      handle(msg).then((out) => (out ? send(200, out) : send(202)), (e: Error) => send(500, { error: e.message }))
    })
  })
  return new Promise((ok, no) => { server.once('error', no); server.listen(o.port, host, () => ok(server)) })
}
