// @vitest-environment node
import { request, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { PassThrough } from 'node:stream'
import { afterEach, describe, expect, it } from 'vitest'
import { memory, projects } from './projects'
import { mcp } from './protocol'
import { http, stdio } from './transports'

const handle = mcp(projects(memory()))
const INIT = { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } } }

let server: Server | undefined
afterEach(() => new Promise<void>((ok) => (server ? server.close(() => ok()) : ok())))

async function start(o: Partial<Parameters<typeof http>[1]> = {}) {
  server = await http(handle, { port: 0, ...o })
  return (server.address() as AddressInfo).port
}

/** A raw request, so Host and Origin can be anything. */
function send(port: number, o: { method?: string; path?: string; headers?: Record<string, string>; body?: unknown }) {
  return new Promise<{ status: number; headers: Record<string, unknown>; body: any }>((ok, no) => {
    const raw = o.body === undefined ? undefined : typeof o.body === 'string' ? o.body : JSON.stringify(o.body)
    const req = request({ host: '127.0.0.1', port, method: o.method ?? 'POST', path: o.path ?? '/mcp', headers: { 'content-type': 'application/json', ...o.headers } }, (res) => {
      let text = ''
      res.on('data', (c) => (text += c))
      res.on('end', () => ok({ status: res.statusCode!, headers: res.headers, body: text ? JSON.parse(text) : null }))
    })
    req.on('error', no)
    req.end(raw)
  })
}

describe('http', () => {
  it('answers JSON-RPC over POST /mcp', async () => {
    const port = await start()
    const r = await send(port, { body: INIT })
    expect(r.status).toBe(200)
    expect(r.headers['content-type']).toBe('application/json')
    expect(r.body.result.serverInfo.name).toBe('crib')
    expect((await send(port, { body: { jsonrpc: '2.0', method: 'notifications/initialized' } })).status).toBe(202)
    expect((await send(port, { body: '{oops' })).body.error.code).toBe(-32700)
    expect((await send(port, { method: 'GET' })).status).toBe(405)
    expect((await send(port, { method: 'DELETE' })).status).toBe(405)
    expect((await send(port, { path: '/', body: INIT })).status).toBe(404)
    expect((await send(port, { body: INIT, headers: { 'mcp-protocol-version': '2000-01-01' } })).status).toBe(400)
    expect((await send(port, { body: INIT, headers: { 'mcp-protocol-version': '2025-06-18' } })).status).toBe(200)
  })

  it('serves pages on this machine, not other sites (DNS rebinding, cross-site requests)', async () => {
    const port = await start({ origins: ['https://chat.example.com'] })
    const local = await send(port, { body: INIT, headers: { origin: 'http://localhost:5173' } })
    expect(local.status).toBe(200)
    expect(local.headers['access-control-allow-origin']).toBe('http://localhost:5173')
    expect((await send(port, { body: INIT, headers: { origin: 'https://chat.example.com' } })).status).toBe(200)
    expect((await send(port, { body: INIT, headers: { origin: 'https://evil.example' } })).status).toBe(403)
    expect((await send(port, { body: INIT, headers: { host: 'evil.example:80' } })).status).toBe(403)
    const pre = await send(port, { method: 'OPTIONS', headers: { origin: 'http://127.0.0.1:3000' } })
    expect(pre.status).toBe(204)
    expect(pre.headers['access-control-allow-headers']).toMatch(/mcp-protocol-version/)
  })

  it('wants the token when it has one, from any host', async () => {
    const port = await start({ token: 's3cret' })
    expect((await send(port, { body: INIT })).status).toBe(401)
    expect((await send(port, { body: INIT, headers: { authorization: 'Bearer nope' } })).status).toBe(401)
    expect((await send(port, { body: INIT, headers: { authorization: 'Bearer s3cret', host: 'crib.home.lan:8788' } })).status).toBe(200)
  })

  it('will not listen beyond this machine without a token', () => {
    expect(() => http(handle, { port: 0, host: '0.0.0.0' })).toThrow(/needs a token/)
  })
})

describe('stdio', () => {
  it('reads a message per line and writes an answer per line, nothing for notifications', async () => {
    const input = new PassThrough(), output = new PassThrough(), lines: any[] = []
    output.on('data', (c) => lines.push(...String(c).trim().split('\n').map((l) => JSON.parse(l))))
    stdio(handle, input, output)
    input.write(`${JSON.stringify(INIT)}\n\n{"jsonrpc":"2.0","method":"notifications/initialized"}\nnot json\n`)
    input.write(`${JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'create_project', arguments: { name: 'Over stdio' } } })}\n`)
    await new Promise((ok) => setTimeout(ok, 50))
    expect(lines.map((l) => l.id).sort()).toEqual([1, 2, null]) // answers come as they are ready
    expect(lines.find((l) => l.id === 2).result.structuredContent).toEqual({ project: 'over-stdio' })
    expect(lines.find((l) => l.id === null).error.code).toBe(-32700)
  })
})
