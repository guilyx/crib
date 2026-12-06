import { beforeAll, describe, expect, it } from 'vitest'
import type { Patch } from 'immer'
import { setLang } from '../lib/i18n'
import { fresh, memory, projects, type Backing } from './projects'
import { mcp, VERSIONS } from './protocol'
import { TOOLS } from './tools'

beforeAll(() => setLang('en'))

type Result = { content: { type: string; text?: string; resource?: { uri: string; mimeType: string; text: string } }[]; structuredContent?: any; isError?: boolean }

function setup(backing: Backing = memory()) {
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
  return { handle, rpc, call, ok, backing }
}

/** A small flat: a living room with a kitchen to its east, a door between them and a window. */
async function flat(s: ReturnType<typeof setup>) {
  const { project } = await s.ok('create_project', { name: 'Test flat' })
  const living = await s.ok('add_room', { project, name: 'Living room', x: 0, y: 0, width: 5, depth: 4 })
  const kitchen = await s.ok('add_room', { project, name: 'Kitchen', x: 5, y: 0, width: 3, depth: 4 })
  return { project: project as string, living: living.room as string, kitchen: kitchen.room as string }
}

describe('protocol', () => {
  it('agrees a version and says what it offers', async () => {
    const { rpc } = setup()
    const a = await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } })
    expect(a.result.protocolVersion).toBe('2025-06-18')
    expect(a.result.capabilities).toEqual({ tools: { listChanged: false } })
    expect(a.result.serverInfo.name).toBe('crib')
    expect(a.result.instructions).toMatch(/metres/)
    expect((await rpc('initialize', { protocolVersion: '1999-01-01' })).result.protocolVersion).toBe(VERSIONS[0])
    expect((await rpc('ping')).result).toEqual({})
  })

  it('lists every tool with a closed schema and hints, without its code', async () => {
    const { tools } = (await setup().rpc('tools/list')).result
    expect(tools.map((t: any) => t.name)).toEqual(TOOLS.map((t) => t.name))
    for (const t of tools) {
      expect(t.run).toBeUndefined()
      expect(t.inputSchema).toMatchObject({ type: 'object', additionalProperties: false })
      expect(t.annotations.openWorldHint).toBe(false)
      expect(t.description.length).toBeGreaterThan(20)
    }
    expect(tools.find((t: any) => t.name === 'get_project').annotations.readOnlyHint).toBe(true)
    expect(tools.find((t: any) => t.name === 'remove').annotations.destructiveHint).toBe(true)
  })

  it('answers JSON-RPC mistakes with JSON-RPC errors, and notifications with nothing', async () => {
    const { handle, rpc } = setup()
    expect(await handle({ jsonrpc: '2.0', method: 'notifications/initialized' })).toBeNull()
    expect(await handle({ jsonrpc: '2.0', id: 1, result: {} })).toBeNull()
    expect((await rpc('resources/list')).error.code).toBe(-32601)
    expect((await rpc('tools/call', { name: 'nope' })).error.code).toBe(-32602)
    expect(((await handle({ id: 1, method: 'ping' })) as any).error.code).toBe(-32600)
    expect(((await handle('hello')) as any).error.code).toBe(-32600)
    expect(((await handle([])) as any).error.code).toBe(-32600)
    const batch = (await handle([{ jsonrpc: '2.0', id: 1, method: 'ping' }, { jsonrpc: '2.0', method: 'x' }, { jsonrpc: '2.0', id: 2, method: 'ping' }])) as any[]
    expect(batch.map((m) => m.id)).toEqual([1, 2])
  })

  it('gives argument mistakes back to the model as tool errors it can act on', async () => {
    const { call } = setup()
    const cases: [string, object, RegExp][] = [
      ['get_project', {}, /"project" is required/],
      ['get_project', { project: 1 }, /"project" should be a string/],
      ['get_project', { project: 'x', colour: 'red' }, /unknown argument "colour"; this tool takes project, level/],
      ['add_opening', { project: 'x', room: 'r', side: 'up' }, /"side" should be one of north, south, east, west/],
      ['place_furniture', { project: 'x', piece: 'bed', count: 1.5 }, /"count" should be an integer/],
      ['place_furniture', { project: 'x', piece: 'bed', count: 40 }, /≤ 12/],
      ['remove', { project: 'x', ids: [] }, /"ids" should be an array/],
      ['list_projects', [], /arguments must be an object/],
    ]
    for (const [name, args, why] of cases) {
      const r = await call(name, args)
      expect(r.isError, name).toBe(true)
      expect(r.content[0].text).toMatch(why)
    }
  })
})

describe('tools', () => {
  it('creates and lists projects', async () => {
    const s = setup()
    const { project } = await s.ok('create_project', { name: 'Flat on Rue Oberkampf' })
    expect(project).toBe('flat-on-rue-oberkampf')
    expect((await s.ok('list_projects')).projects).toEqual([{ id: project, name: 'Flat on Rue Oberkampf', levels: 1 }])
    expect((await s.call('get_project', { project: 'nope' })).content[0].text).toMatch(/no such project/)
  })

  it('builds rooms that share their walls', async () => {
    const s = setup(), f = await flat(s)
    const p = await s.ok('get_project', { project: f.project })
    expect(p.rooms.map((r: any) => [r.name, r.type, r.area])).toEqual([['Living room', 'living', 20], ['Kitchen', 'kitchen', 12]])
    expect(p.walls).toHaveLength(7)
    const shared = p.walls.filter((w: any) => !w.exterior)
    expect(shared).toHaveLength(1)
    expect(shared[0]).toMatchObject({ from: [5, 0], to: [5, 4], thickness: 0.1 })
    const over = await s.ok('add_room', { project: f.project, name: 'Office', x: 7, y: 2, width: 3, depth: 3 })
    expect(over.warnings).toEqual(['overlaps Kitchen by 2 m²'])
    const bad = await s.call('add_room', { project: f.project, name: 'Hall' })
    expect(bad.content[0].text).toMatch(/give x, y, width and depth/)
    const L = await s.ok('add_room', { project: f.project, name: 'Bedroom', outline: [[0, 4], [4, 4], [4, 8], [0, 8]] })
    expect(L.walls).toHaveLength(3) // its north side is the living room's south wall
  })

  it('puts doors and windows on the side asked, and says when one will not go', async () => {
    const s = setup(), f = await flat(s)
    const door = await s.ok('add_opening', { project: f.project, room: 'Living room', side: 'east' })
    const window = await s.ok('add_opening', { project: f.project, room: f.kitchen, side: 'north', type: 'window', position: 0.5 })
    const p = await s.ok('get_project', { project: f.project })
    const byId = (id: string) => p.openings.find((o: any) => o.id === id)
    expect(byId(door.opening)).toMatchObject({ type: 'door', at: [5, 2], width: 0.83 })
    expect(byId(window.opening)).toMatchObject({ type: 'window', at: [6.5, 0], width: 1.2 })
    expect(p.walls.find((w: any) => w.id === door.wall).exterior).toBe(false) // the shared wall
    const twice = await s.call('add_opening', { project: f.project, room: 'Kitchen', side: 'west' })
    expect(twice.content[0].text).toMatch(/overlap door/)
    const unknown = await s.call('add_opening', { project: f.project, room: 'Garage', side: 'west' })
    expect(unknown.content[0].text).toMatch(/no room "Garage". There are: Living room \(r_\w+\), Kitchen/)
  })

  it('places furniture where it fits, by id or by name, and lists the catalogue', async () => {
    const s = setup(), f = await flat(s)
    const sofa = await s.ok('place_furniture', { project: f.project, piece: 'sofa_3', room: 'Living room' })
    expect(sofa.placed).toHaveLength(1)
    expect(sofa.placed[0]).toMatchObject({ piece: 'sofa_3', room: 'Living room' })
    const bed = await s.ok('place_furniture', { project: f.project, piece: 'double bed 140', room: f.living })
    expect(bed.placed[0].piece).toBe('bed_double')
    const beds = await s.call('place_furniture', { project: f.project, piece: 'bed_king', room: 'Kitchen', count: 6 })
    expect(beds.content[0].text).toMatch(/Only \d+ fitted/)
    const nope = await s.call('place_furniture', { project: f.project, piece: 'sofa bed 9000' })
    expect(nope.content[0].text).toMatch(/no piece "sofa bed 9000" in the catalogue/)
    const near = await s.call('place_furniture', { project: f.project, piece: 'sofa' })
    expect(near.content[0].text).toMatch(/Did you mean: sofa_2/)
    const { pieces } = await s.ok('find_furniture', { query: 'beds' })
    expect(pieces.length).toBeGreaterThan(2)
    expect(pieces.every((p: any) => /bed/i.test(`${p.id} ${p.name} ${p.category}`))).toBe(true)
    expect(pieces.map((p: any) => p.id)).toContain('bed_king')
    expect(pieces[0]).toMatchObject({ size: expect.any(Array), category: expect.any(String) })
  })

  it('needs rooms before furniture', async () => {
    const s = setup(), { project } = await s.ok('create_project', { name: 'Empty' })
    expect((await s.call('place_furniture', { project, piece: 'sofa_3' })).content[0].text).toMatch(/add_room first/)
  })

  it('moves, turns and resizes a piece', async () => {
    const s = setup(), f = await flat(s)
    const { placed: [t] } = await s.ok('place_furniture', { project: f.project, piece: 'dining_table', room: 'Living room' })
    const m = await s.ok('move_furniture', { project: f.project, id: t.id, x: 2.5, y: 2, rotation: 90, width: 2 })
    expect(m.piece).toMatchObject({ x: 2.5, y: 2, rotation: 90, room: 'Living room' })
    expect(m.piece.size[0]).toBe(2)
    const into = await s.ok('move_furniture', { project: f.project, id: t.id, x: 5, y: 2 })
    expect(into.problems.join()).toMatch(/through a wall|blocks a door/)
    expect((await s.call('move_furniture', { project: f.project, id: 'zz' })).content[0].text).toMatch(/no piece zz/)
  })

  it('furnishes rooms from their type and styles them', async () => {
    const s = setup(), f = await flat(s)
    const k = await s.ok('furnish', { project: f.project, room: 'Kitchen' })
    expect(k.placed.length).toBeGreaterThan(2)
    expect(k.placed.every((p: any) => p.room === 'Kitchen')).toBe(true)
    const rest = await s.ok('furnish', { project: f.project })
    expect(rest.placed.every((p: any) => p.room === 'Living room')).toBe(true)
    const st = await s.ok('apply_style', { project: f.project, style: 'sage' })
    expect(st.rooms).toBe(2)
    const p = await s.ok('get_project', { project: f.project })
    expect(p.rooms.map((r: any) => r.floor)).toEqual(['parquet', 'tile'])
    expect(p.rooms[0].wallColor).toBe('#cdd8c4')
    expect(p.budget).toBeGreaterThan(0)
  })

  it('renames and refinishes a room', async () => {
    const s = setup(), f = await flat(s)
    await s.ok('update_room', { project: f.project, room: 'Kitchen', name: 'Cuisine', floor: 'stone', wall_color: '#E8DFD0' })
    const p = await s.ok('get_project', { project: f.project })
    expect(p.rooms[1]).toMatchObject({ name: 'Cuisine', floor: 'stone', wallColor: '#E8DFD0' })
    expect((await s.call('update_room', { project: f.project, room: 'Cuisine', wall_color: 'beige' })).content[0].text).toMatch(/#e8dfd0/)
  })

  it('adds levels and builds on them', async () => {
    const s = setup(), f = await flat(s)
    const { level } = await s.ok('add_level', { project: f.project, name: 'First floor' })
    await s.ok('add_room', { project: f.project, level: 'First floor', name: 'Bedroom', x: 0, y: 0, width: 4, depth: 4 })
    const up = await s.ok('get_project', { project: f.project, level })
    expect(up.levels.map((l: any) => [l.name, l.elevation])).toEqual([['Ground floor', 0], ['First floor', 2.7]])
    expect(up.rooms.map((r: any) => r.name)).toEqual(['Bedroom'])
    expect((await s.ok('get_project', { project: f.project })).rooms).toHaveLength(2)
    expect((await s.call('get_project', { project: f.project, level: 'Attic' })).content[0].text).toMatch(/no level "Attic"/)
  })

  it('removes things by id, a wall with its openings, and refuses ids it does not know', async () => {
    const s = setup(), f = await flat(s)
    const door = await s.ok('add_opening', { project: f.project, room: 'Kitchen', side: 'west' })
    const { placed: [sofa] } = await s.ok('place_furniture', { project: f.project, piece: 'sofa_3', room: 'Living room' })
    expect((await s.call('remove', { project: f.project, ids: [sofa.id, 'ghost'] })).content[0].text).toMatch(/nothing has the id ghost/)
    await s.ok('remove', { project: f.project, ids: [sofa.id, door.wall, f.kitchen] })
    const p = await s.ok('get_project', { project: f.project })
    expect(p.furniture).toEqual([])
    expect(p.openings).toEqual([])
    expect(p.rooms.map((r: any) => r.name)).toEqual(['Living room'])
    expect(p.walls).toHaveLength(6)
  })

  it('exports every format', async () => {
    const s = setup(), f = await flat(s)
    await s.ok('furnish', { project: f.project })
    const want: Record<string, [string, RegExp]> = {
      svg: ['image/svg+xml', /^<svg/], dxf: ['image/vnd.dxf', /SECTION/], ifc: ['application/x-step', /ISO-10303-21/],
      csv: ['text/csv', /\n/], json: ['application/json', /"levels"/],
    }
    for (const [format, [mime, body]] of Object.entries(want)) {
      const r = await s.call('export', { project: f.project, format })
      expect(r.isError, format).toBeFalsy()
      const file = r.content[1].resource!
      expect(file.uri).toBe(`crib://projects/${f.project}/${f.project}.${format}`)
      expect(file.mimeType).toBe(mime)
      expect(file.text).toMatch(body)
    }
    const json = JSON.parse((await s.call('export', { project: f.project, format: 'json' })).content[1].resource!.text)
    expect(json.plan.levels[0].rooms).toHaveLength(2)
  })
})

describe('undo and live editing', () => {
  it('takes back this connection\'s changes in order', async () => {
    const s = setup(), f = await flat(s)
    await s.ok('apply_style', { project: f.project, style: 'sage' })
    expect((await s.ok('undo', { project: f.project })).undone).toBe(true)
    expect((await s.ok('get_project', { project: f.project })).rooms[0].wallColor).toBe('#efeae2')
    expect((await s.ok('undo', { project: f.project })).undone).toBe(true)
    expect((await s.ok('get_project', { project: f.project })).rooms.map((r: any) => r.name)).toEqual(['Living room'])
  })

  it('will not undo over someone else\'s edit', async () => {
    const store = memory(), s = setup(store), f = await flat(s)
    const d = store.docs[f.project]
    store.docs[f.project] = { ...d, plan: { ...d.plan, name: 'Renamed in crib' } }
    expect((await s.ok('undo', { project: f.project })).undone).toBe(false)
    expect((await s.ok('list_projects')).projects[0].name).toBe('Renamed in crib')
  })

  it('sends each edit to whoever has the project open, and follows theirs', async () => {
    const store = memory(), sent: any[] = []
    let push: (m: any) => void = () => {}
    const backing: Backing = { ...store, live: async (_, on) => { push = on; return { send: (m) => sent.push(m), open: () => true } } }
    const s = setup(backing), { project } = await s.ok('create_project', { name: 'Live' })
    await s.ok('add_room', { project, name: 'Kitchen', x: 0, y: 0, width: 3, depth: 3 })
    expect(sent.map((m) => [m.type, m.target])).toEqual([['patch', 'plan']])
    expect(sent[0].patches.every((p: Patch) => p.path[0] === 'levels')).toBe(true)
    await s.ok('apply_style', { project, style: 'warm' })
    expect(sent.at(-1).target).toBe('design')
    // a person renames the room in crib: the mirror follows, and undo now refuses
    push({ type: 'patch', target: 'design', patches: [{ op: 'replace', path: ['rooms', Object.keys(store.docs[project].design.rooms)[0], 'name'], value: 'Cuisine' }] })
    expect((await s.ok('get_project', { project })).rooms[0].name).toBe('Cuisine')
    expect((await s.ok('undo', { project })).undone).toBe(false)
    push({ type: 'state', design: { ...fresh(), savedAt: 1 } })
    expect((await s.ok('get_project', { project })).rooms[0].name).toBe('Kitchen')
  })

  it('runs edits to one project one at a time', async () => {
    const s = setup(), f = await flat(s)
    await Promise.all(['sofa_3', 'armchair', 'coffee_table', 'rug'].map((piece) => s.ok('place_furniture', { project: f.project, piece, room: 'Living room' })))
    expect((await s.ok('get_project', { project: f.project })).furniture).toHaveLength(4)
  })
})
