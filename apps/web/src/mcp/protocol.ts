// The Model Context Protocol, server side: JSON-RPC 2.0 messages in, answers out. Tools, resources
// and prompts; no sampling, no subscriptions. Transport-free: stdio and HTTP (transports.ts) feed it.
import type { Projects } from './projects'
import { getPrompt, listResources, PROMPTS, readResource, TEMPLATES } from './resources'
import { INSTRUCTIONS, TOOLS, type Tool } from './tools'

/** Newest first; a client asking for one of these gets it, any other gets the newest. */
export const VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05']

type Id = string | number | null
type Msg = { jsonrpc?: unknown; id?: Id; method?: unknown; params?: Record<string, unknown>; result?: unknown; error?: unknown }
type Schema = Tool['inputSchema']['properties'][string]

const fits = (s: Schema, v: unknown): boolean =>
  s.enum ? s.enum.includes(v)
    : s.type === 'string' ? typeof v === 'string'
      : s.type === 'number' || s.type === 'integer' ? typeof v === 'number' && Number.isFinite(v) && (s.type === 'number' || Number.isInteger(v)) && !(v < (s.minimum ?? -Infinity)) && !(v > (s.maximum ?? Infinity))
        : s.type === 'boolean' ? typeof v === 'boolean'
          : s.type === 'array' ? Array.isArray(v) && v.length >= (s.minItems ?? 0) && v.length <= (s.maxItems ?? Infinity) && v.every((x) => !s.items || fits(s.items, x))
            : true

/** Why these arguments will not do, in words a model can act on; null when they will. */
export function invalid(schema: Tool['inputSchema'], args: unknown): string | null {
  if (!args || typeof args !== 'object' || Array.isArray(args)) return 'arguments must be an object'
  const a = args as Record<string, unknown>
  for (const k of schema.required ?? []) if (a[k] === undefined) return `"${k}" is required`
  for (const [k, v] of Object.entries(a)) {
    const s = schema.properties[k]
    if (!s) return `unknown argument "${k}"; this tool takes ${Object.keys(schema.properties).join(', ') || 'none'}`
    if (v !== undefined && !fits(s, v)) {
      const want = s.enum ? `one of ${s.enum.join(', ')}` : `a${s.type === 'integer' || s.type === 'array' ? 'n' : ''} ${s.type}${s.minimum !== undefined ? ` ≥ ${s.minimum}` : ''}${s.maximum !== undefined ? ` ≤ ${s.maximum}` : ''}`
      return `"${k}" should be ${want}`
    }
  }
  return null
}

export function mcp(projects: Projects, info = { name: 'crib', version: '1.0.0' }) {
  const ok = (id: Id, result: unknown) => ({ jsonrpc: '2.0' as const, id, result })
  const fail = (id: Id, code: number, message: string) => ({ jsonrpc: '2.0' as const, id, error: { code, message } })

  async function call(params: Msg['params'] = {}) {
    const tool = TOOLS.find((t) => t.name === params.name)
    if (!tool) return null
    const args = params.arguments ?? {}, why = invalid(tool.inputSchema, args)
    // a mistake in the arguments is the model's to fix: it comes back as a tool error it can read
    if (why) return { content: [{ type: 'text', text: `Invalid arguments: ${why}.` }], isError: true }
    try {
      const out = await tool.run(args as Record<string, unknown>, projects)
      return {
        content: [
          { type: 'text', text: out.text },
          ...(out.image ? [{ type: 'image', ...out.image }] : []),
          ...(out.file ? [{ type: 'resource', resource: out.file }] : []),
        ],
        ...(out.data && { structuredContent: out.data }),
      }
    } catch (e) {
      return { content: [{ type: 'text', text: (e as Error).message }], isError: true }
    }
  }

  async function one(m: Msg): Promise<object | null> {
    if (!m || typeof m !== 'object' || Array.isArray(m)) return fail(null, -32600, 'Invalid Request')
    const id = m.id ?? null
    if (typeof m.method !== 'string') return 'result' in m || 'error' in m ? null : fail(id, -32600, 'Invalid Request') // a client's answer: we ask nothing
    if (!('id' in m)) return null // notifications (initialized, cancelled, ...) need no answer
    if (m.jsonrpc !== '2.0') return fail(id, -32600, 'Invalid Request: jsonrpc must be "2.0"')
    switch (m.method) {
      case 'initialize': {
        const asked = m.params?.protocolVersion
        return ok(id, {
          protocolVersion: VERSIONS.includes(asked as string) ? asked : VERSIONS[0],
          capabilities: { tools: { listChanged: false }, resources: { listChanged: false }, prompts: { listChanged: false } },
          serverInfo: { ...info, title: 'crib: home design' },
          instructions: INSTRUCTIONS,
        })
      }
      case 'ping': return ok(id, {})
      case 'tools/list': return ok(id, { tools: TOOLS.map(({ name, title, description, inputSchema, annotations }) => ({ name, title, description, inputSchema, annotations })) })
      case 'tools/call': {
        const r = await call(m.params)
        return r ? ok(id, r) : fail(id, -32602, `Unknown tool: ${String(m.params?.name)}`)
      }
      case 'resources/list': return ok(id, { resources: await listResources(projects) })
      case 'resources/templates/list': return ok(id, { resourceTemplates: TEMPLATES })
      case 'resources/read': {
        const uri = String(m.params?.uri ?? ''), r = await readResource(projects, uri)
        return r ? ok(id, { contents: [r] }) : fail(id, -32002, `Resource not found: ${uri}`)
      }
      case 'prompts/list': return ok(id, { prompts: PROMPTS.map(({ name, title, description, arguments: args }) => ({ name, title, description, arguments: args })) })
      case 'prompts/get': {
        try {
          const r = getPrompt(m.params?.name, m.params?.arguments as Record<string, unknown>)
          return r ? ok(id, r) : fail(id, -32602, `Unknown prompt: ${String(m.params?.name)}`)
        } catch (e) { return fail(id, -32602, (e as Error).message) }
      }
      default: return fail(id, -32601, `Method not found: ${m.method}`)
    }
  }

  /** One message or a batch; null when nothing is to be sent back. */
  return async (body: unknown): Promise<object | null> => {
    if (!Array.isArray(body)) return one(body as Msg)
    if (!body.length) return fail(null, -32600, 'Invalid Request: empty batch')
    const out = (await Promise.all(body.map((m) => one(m as Msg)))).filter(Boolean)
    return out.length ? out : null
  }
}
