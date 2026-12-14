// For the tests: an MCP server on an in-memory crib, called the way a client calls it.
import { mcp } from './protocol'
import { memory, projects, type Backing } from './projects'

export type Result = { content: { type: string; text?: string; data?: string; mimeType?: string; resource?: { uri: string; mimeType: string; text?: string; blob?: string } }[]; structuredContent?: any; isError?: boolean }

export function setup(backing: Backing = memory()) {
  const handle = mcp(projects(backing))
  let n = 0
  const rpc = (method: string, params?: object) => handle({ jsonrpc: '2.0', id: ++n, method, params }) as Promise<any>
  const call = async (name: string, args: object = {}): Promise<Result> => (await rpc('tools/call', { name, arguments: args })).result
  /** a tool that must work: its structured answer */
  const ok = async (name: string, args: object = {}) => {
    const r = await call(name, args)
    if (r.isError) throw new Error(`${name}: ${r.content[0].text}`)
    return r.structuredContent ?? {}
  }
  /** a tool that must fail: what it says */
  const no = async (name: string, args: object = {}) => {
    const r = await call(name, args)
    if (!r.isError) throw new Error(`${name} should have failed`)
    return r.content[0].text!
  }
  return { handle, rpc, call, ok, no, backing }
}
export type Session = ReturnType<typeof setup>

/** A small flat: a living room with a kitchen to its east. */
export async function flat(s: Session) {
  const { project } = await s.ok('create_project', { name: 'Test flat' })
  const living = await s.ok('add_room', { project, name: 'Living room', x: 0, y: 0, width: 5, depth: 4 })
  const kitchen = await s.ok('add_room', { project, name: 'Kitchen', x: 5, y: 0, width: 3, depth: 4 })
  return { project: project as string, living: living.room as string, kitchen: kitchen.room as string }
}
