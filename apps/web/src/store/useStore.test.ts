import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Design, HousePlan } from '../lib/types'
import type { LiveMessage } from '../lib/live'

const saves: { kind: 'design' | 'plan'; body: unknown }[] = []
let release: (() => void)[] = []
const read = { walls: [] as unknown[], rooms: [] as unknown[], openings: [] as unknown[], notes: ['ok'] }
vi.mock('../lib/api', () => ({
  api: {
    vectorize: vi.fn(async () => read),
    uploadModel: vi.fn(async () => ({ file: 'models/abc.glb' })),
    saveDesign: vi.fn((_id: string, d: Design) => new Promise((ok) => {
      saves.push({ kind: 'design', body: d })
      release.push(() => ok({ ok: true, savedAt: 1 }))
    })),
    savePlan: vi.fn((_id: string, p: HousePlan) => new Promise((ok) => {
      saves.push({ kind: 'plan', body: p })
      release.push(() => ok({ ok: true }))
    })),
  },
}))

const { useStore, startSpot, attachLive, selectedItems, issuesOf } = await import('./useStore')
const { effectiveLevel } = await import('../lib/structure')

const plan = (): HousePlan => ({
  id: 'h', name: 'H', units: 'm', footprint: { width: 10, depth: 8 },
  site: { groundZ: 0, drivewayZ: 0, driveway: [], lot: [] },
  levels: [{
    id: 'rdc', name: 'RDC', elevation: 0, height: 2.5, slab: 0.2, openings: [], stairs: [], floorHoles: [],
    rooms: [{ id: 'r1', name: 'Living', type: 'living', polygon: [[0, 0], [5, 0], [5, 4], [0, 4]], floor: 'parquet', wallColor: '#fff', ceiling: true }],
    walls: [
      { id: 'w1', from: [0, 0], to: [5, 0], thickness: 0.2, exterior: true },
      { id: 'w2', from: [5, 0], to: [5, 4], thickness: 0.2, exterior: true },
    ],
  }],
  roof: { type: 'gable', ridgeAxis: 'x', pitch: 0, eave: 2.7, overhang: 0.3 },
  photos: {}, drawings: [],
})
const design = (): Design => ({
  version: 2, rooms: { r1: { wallColor: '#eee' } }, scenes: {}, walls: {}, addedWalls: [], openings: {}, addedOpenings: [],
  items: [
    { id: 'a', catalog: 'sofa', level: 'rdc', position: [1, 0, 1], rotationY: 0, scale: [1, 1, 1] },
    { id: 'b', catalog: 'table', level: 'rdc', position: [3, 0, 2], rotationY: 0, scale: [1, 1, 1] },
  ],
})

const s = () => useStore.getState()

beforeEach(async () => {
  vi.useFakeTimers()
  vi.clearAllTimers()
  // let saves left over from the previous test finish, so both save chains start idle
  for (let i = 0; i < 5; i++) {
    while (release.length) release.shift()!()
    await vi.advanceTimersByTimeAsync(0)
  }
  saves.length = 0
  useStore.setState({ houseId: 'h', plan: plan(), design: design(), history: [], future: [], levelId: 'rdc', dirty: false, planDirty: false })
  s().endGesture()
})

describe('structural sharing', () => {
  it('moving one item leaves everything else referentially equal', () => {
    const before = s()
    s().updateItem('a', { position: [2, 0, 1] })
    const after = s()
    expect(after.design).not.toBe(before.design)
    expect(after.design.items[0]).not.toBe(before.design.items[0])
    expect(after.design.items[1]).toBe(before.design.items[1]) // the table did not move
    expect(after.design.rooms).toBe(before.design.rooms)
    expect(after.plan).toBe(before.plan)
  })

  it('effective structure survives furniture edits as the same object', () => {
    const e1 = effectiveLevel(s().plan!, s().design, 'rdc')
    s().updateItem('a', { position: [2, 0, 1] })
    expect(effectiveLevel(s().plan!, s().design, 'rdc')).toBe(e1)
    s().moveWall('w1', [0, 0], [6, 0])
    expect(effectiveLevel(s().plan!, s().design, 'rdc')).not.toBe(e1)
  })
})

describe('undo history', () => {
  it('a drag is one undo step, however many updates it sends', () => {
    for (let i = 0; i < 60; i++) {
      s().updateItem('a', { position: [1 + i * 0.01, 0, 1] })
      vi.advanceTimersByTime(16)
    }
    expect(s().history).toHaveLength(1)
    s().undo()
    expect(s().design.items[0].position).toEqual([1, 0, 1])
  })

  it('endGesture separates two quick drags; a different field is a new step', () => {
    s().updateItem('a', { position: [2, 0, 1] })
    s().endGesture()
    s().updateItem('a', { position: [3, 0, 1] })
    s().updateItem('a', { rotationY: 1 })
    expect(s().history).toHaveLength(3)
  })

  it('a pause longer than the burst window starts a new step', () => {
    s().updateItem('a', { position: [2, 0, 1] })
    vi.advanceTimersByTime(2000)
    s().updateItem('a', { position: [3, 0, 1] })
    expect(s().history).toHaveLength(2)
  })

  it('batch makes a room and its walls one step', () => {
    s().batch(() => {
      s().addRoom([[6, 0], [8, 0], [8, 2], [6, 2]])
      s().addWall([6, 0], [8, 0])
      s().addWall([8, 0], [8, 2])
    })
    expect(s().history).toHaveLength(1)
    expect(s().plan!.levels[0].rooms).toHaveLength(2)
    s().undo()
    expect(s().plan!.levels[0].rooms).toHaveLength(1)
    expect(s().plan!.levels[0].walls).toHaveLength(2)
  })

  it('moving a wall drags the room corner and the shared wall end; undo restores all', () => {
    const original = s().plan
    s().moveWall('w2', [5.5, 0], [5.5, 4])
    const l = s().plan!.levels[0]
    expect(l.rooms[0].polygon[1]).toEqual([5.5, 0])
    expect(l.walls.find((w) => w.id === 'w1')!.to).toEqual([5.5, 0])
    s().undo()
    expect(s().plan).toBe(original)
    s().redo()
    expect(s().plan!.levels[0].rooms[0].polygon[1]).toEqual([5.5, 0])
  })

  it('undo only schedules a save for what the step changed', () => {
    s().updateItem('a', { position: [2, 0, 1] })
    useStore.setState({ dirty: false, planDirty: false })
    s().undo()
    expect(s().dirty).toBe(true)
    expect(s().planDirty).toBe(false)
  })
})

describe('saving', () => {
  it('saves run one at a time and each sends the latest state', async () => {
    s().updateItem('a', { position: [2, 0, 1] })
    const first = s().save()
    s().updateItem('b', { position: [9, 0, 9] })
    const second = s().save()
    await vi.advanceTimersByTimeAsync(0)
    expect(saves).toHaveLength(1) // the second waits for the first
    release.shift()!()
    await first
    await vi.advanceTimersByTimeAsync(0)
    expect(saves).toHaveLength(2)
    expect((saves[1].body as Design).items[1].position).toEqual([9, 0, 9])
    release.shift()!()
    await second
    expect(s().dirty).toBe(false)
  })

  it('an edit made while a save is in flight keeps the project dirty', async () => {
    s().updateItem('a', { position: [2, 0, 1] })
    const p = s().save()
    await vi.advanceTimersByTimeAsync(0)
    s().updateItem('a', { position: [4, 0, 1] })
    release.shift()!()
    await p
    expect(s().dirty).toBe(true)
  })

  it('leaving the page flushes a pending autosave instead of dropping it', async () => {
    s().moveWall('w1', [0, 0], [6, 0])
    expect(saves).toHaveLength(0)
    window.dispatchEvent(new Event('pagehide'))
    await vi.advanceTimersByTimeAsync(0)
    expect(saves.map((x) => x.kind)).toContain('plan')
  })
})

describe('tour start', () => {
  it('stands at one end of the living room, looking along it', () => {
    const s = startSpot(plan(), { ...design(), items: [] }, plan().levels[0])
    // the room is 5 × 4 m: a quarter back from the centre along x, facing +x
    expect(s.position[0]).toBeCloseTo(1.25)
    expect(s.position[2]).toBeCloseTo(2)
    expect(s.yaw).toBeCloseTo(-Math.PI / 2)
    expect(s.auto).toBe(true)
  })
  it('picks the biggest living room when a traced plan calls every room one', () => {
    const p = plan()
    p.levels[0].rooms.push({ ...p.levels[0].rooms[0], id: 'r2', name: 'Room 2', polygon: [[0, 5], [9, 5], [9, 11], [0, 11]] })
    const s = startSpot(p, { ...design(), items: [] }, p.levels[0])
    expect(s.position[2]).toBeCloseTo(8)
  })
  it('starts again from the plan as it is now, but keeps a spot the user picked', () => {
    useStore.setState({ plan: plan(), design: design(), mode: 'design', spawn: { level: 'rdc', position: [9, 1.62, 7], yaw: 0, auto: true } })
    useStore.getState().setMode('tour')
    expect(useStore.getState().spawn?.position[0]).toBeLessThan(5)
    useStore.setState({ mode: 'design', spawn: { level: 'rdc', position: [9, 1.62, 7], yaw: 0 } })
    useStore.getState().setMode('tour')
    expect(useStore.getState().spawn?.position[0]).toBe(9)
  })
})

describe('live editing', () => {
  it('sends each edit as patches that rebuild it on another screen', () => {
    const sent: LiveMessage[] = []
    attachLive({ send: (m) => sent.push(m), close: () => {} })
    useStore.setState({ plan: plan(), design: design(), history: [], future: [] })
    const before = { plan: useStore.getState().plan!, design: useStore.getState().design }
    useStore.getState().updateItem('a', { position: [2, 0, 3] })
    useStore.getState().removeWall('w2') // touches plan and design in one step
    const after = { plan: useStore.getState().plan, design: useStore.getState().design }
    expect(sent.map((m) => m.type === 'patch' && m.target)).toEqual(['design', 'plan', 'design'])
    // the other screen: same starting point, our messages applied in order
    useStore.setState({ ...before, dirty: false, planDirty: false, history: [] })
    for (const m of sent) useStore.getState().applyRemote(m)
    expect(useStore.getState().design).toEqual(after.design)
    expect(useStore.getState().plan).toEqual(after.plan)
    // someone else's edit is theirs to undo and to save
    expect(useStore.getState().history).toEqual([])
    expect(useStore.getState().dirty).toBe(false)
    attachLive(null)
  })

  it('sends whole documents after an undo, and answers a newcomer with the latest state', () => {
    const sent: LiveMessage[] = []
    attachLive({ send: (m) => sent.push(m), close: () => {} })
    useStore.setState({ plan: plan(), design: design(), history: [], future: [] })
    useStore.getState().updateItem('b', { color: '#123456' })
    useStore.getState().undo()
    expect(sent.at(-1)).toMatchObject({ type: 'state', design: { items: design().items } })
    useStore.getState().applyRemote({ type: 'hello' })
    expect(sent.at(-1)).toMatchObject({ type: 'state', plan: { id: 'h' } })
    useStore.getState().applyRemote({ type: 'peers', count: 3 })
    expect(useStore.getState().peers).toBe(2)
    attachLive(null)
  })

  it('never lets a late full state overwrite unsaved local work', () => {
    useStore.setState({ plan: plan(), design: design(), dirty: true })
    useStore.getState().applyRemote({ type: 'state', design: { ...design(), items: [] } })
    expect(useStore.getState().design.items).toHaveLength(2)
  })
})

describe('several pieces at once', () => {
  const real = (id: string, x: number, z: number) => ({ id, catalog: 'nightstand', level: 'rdc', position: [x, 0, z] as [number, number, number], rotationY: 0, scale: [1, 1, 1] as [number, number, number] })

  it('Shift+click builds a selection, a plain click starts over, deleted pieces drop out', () => {
    s().select('a'); s().toggleSelect('b')
    expect(selectedItems(s())).toEqual(['a', 'b'])
    expect(s().selectedId).toBe('b') // the inspector shows the last one picked
    s().toggleSelect('a')
    expect(selectedItems(s())).toEqual(['b'])
    s().selectMany(['a', 'b']); s().select('a')
    expect(selectedItems(s())).toEqual(['a'])
    s().selectMany(['a', 'b']); s().removeItems(['a'])
    expect(selectedItems(s())).toEqual(['b'])
  })

  it('moves, duplicates and deletes a group, one undo step each', () => {
    s().updateItems({ a: { position: [2, 0, 1] }, b: { position: [4, 0, 2] } })
    s().updateItems({ a: { position: [2.05, 0, 1] }, b: { position: [4.05, 0, 2] } }) // the same drag
    expect(s().history).toHaveLength(1)
    s().duplicateItems(['a', 'b'])
    expect(s().design.items).toHaveLength(4)
    const copies = selectedItems(s())
    expect(copies).toHaveLength(2)
    expect(copies).not.toContain('a')
    s().removeItems(copies)
    expect(s().design.items.map((i) => i.id)).toEqual(['a', 'b'])
    s().undo()
    expect(s().design.items).toHaveLength(4)
    expect(s().history).toHaveLength(2)
  })

  it('copies and pastes a group beside the originals', () => {
    useStore.setState({ design: { ...design(), items: [real('n1', 1, 1), real('n2', 2, 1)] } })
    s().copyItems(['n1', 'n2'])
    expect(s().pasteItem()).toBe(true)
    const pasted = s().design.items.slice(2)
    expect(pasted.map((i) => i.position)).toEqual([[1.6, 0, 1.6], [2.6, 0, 1.6]])
    expect(selectedItems(s())).toEqual(pasted.map((i) => i.id))
  })

  it('works out furniture problems once per edit', () => {
    useStore.setState({ design: { ...design(), items: [real('n1', 1, 1), real('n2', 1.2, 1)] } })
    const first = issuesOf(s())
    expect(first.get('n1')?.[0]).toMatchObject({ kind: 'overlap', other: 'n2' })
    expect(issuesOf(s())).toBe(first) // nothing changed, nothing worked out again
    s().updateItems({ n2: { position: [3, 0, 2] } })
    expect(issuesOf(s()).size).toBe(0)
  })
})

describe('stairs', () => {
  it('a flight comes with its hole in the floor above; both go, and come back, together', () => {
    const p = plan()
    p.levels.push({ ...p.levels[0], id: 'etg', name: 'Étage', elevation: 2.7, rooms: [], walls: [], stairs: [], floorHoles: [] })
    useStore.setState({ plan: p })
    const id = s().addStair([1, 1], [4.5, 1])!
    const [rdc, etg] = s().plan!.levels
    expect(rdc.stairs).toHaveLength(1)
    expect(rdc.stairs![0].steps).toBe(15) // 2.7 m in 18 cm risers
    expect(etg.floorHoles).toHaveLength(1)
    expect(s().selectedId).toBe(`stair:${id}`)
    expect(s().addStair([1, 1], [1.2, 1])).toBeNull() // too short to be a flight
    s().removeStair(id)
    expect(s().plan!.levels[0].stairs).toHaveLength(0)
    expect(s().plan!.levels[1].floorHoles).toHaveLength(0)
    s().undo()
    expect(s().plan!.levels[1].floorHoles).toHaveLength(1)
  })
})

describe('smart plans', () => {
  const box = (id: string, x0: number, y0: number, x1: number, y1: number) =>
    ({ id, name: 'Room', type: 'living' as const, polygon: [[x0, y0], [x1, y0], [x1, y1], [x0, y1]] as [number, number][], floor: 'parquet' as const, wallColor: '#fff', ceiling: true })
  const wall = (id: string, from: [number, number], to: [number, number], exterior = true) => ({ id, from, to, thickness: exterior ? 0.3 : 0.1, exterior })

  it('reads a drawing into rooms typed by their shape and named in the interface language, as one step', async () => {
    // two bedrooms-sized rooms and a big one with the windows: not three living rooms
    read.walls = [wall('a', [0, 0], [12, 0]), wall('b', [12, 0], [12, 6]), wall('c', [12, 6], [0, 6]), wall('d', [0, 6], [0, 0]), wall('p', [6, 0], [6, 6], false), wall('q', [6, 3], [12, 3], false)]
    read.rooms = [box('big', 0, 0, 6, 6), box('s1', 6, 0, 12, 3), box('s2', 6, 3, 12, 6)]
    read.openings = [
      { id: 'w1', wall: 'd', type: 'window', offset: 1.5, width: 1.2, height: 1.2, sill: 0.9 }, { id: 'w2', wall: 'd', type: 'window', offset: 4.5, width: 1.2, height: 1.2, sill: 0.9 },
      { id: 'w3', wall: 'a', type: 'window', offset: 9, width: 1, height: 1.2, sill: 0.9 }, { id: 'w4', wall: 'c', type: 'window', offset: 3, width: 1, height: 1.2, sill: 0.9 },
      { id: 'd1', wall: 'p', type: 'door', offset: 1.5, width: 0.8, height: 2, sill: 0 }, { id: 'd2', wall: 'p', type: 'door', offset: 4.5, width: 0.8, height: 2, sill: 0 },
    ]
    const p = plan()
    p.drawings = [{ id: 'dr', name: 'plan', file: 'plans/p.png', transform: { x: 0, y: 0, scale: 0.01, rotation: 0, opacity: 1 } }]
    useStore.setState({ plan: p, backdropId: 'dr' })
    expect(await s().generateFromDrawing()).toBe('6 walls, 3 rooms, 6 openings found.')
    const rooms = s().plan!.levels[0].rooms
    const { ROOM_LABELS } = await import('../lib/styles')
    const { t } = await import('../lib/i18n')
    expect(new Set(rooms.map((r) => r.type)).size).toBeGreaterThan(1)
    for (const r of rooms) expect(r.name.replace(/ \d+$/, '')).toBe(t(ROOM_LABELS[r.type]))
    expect(s().history).toHaveLength(1)
  })

  it('furnishes a room around what already stands there, as one step, and the empty rooms of a level', async () => {
    const p = plan()
    p.levels[0].rooms = [{ ...box('bed', 0, 0, 4, 3.5), type: 'bedroom' }, { ...box('liv', 4, 0, 10, 5), type: 'living' }]
    p.levels[0].walls = [wall('a', [0, 0], [10, 0]), wall('b', [10, 0], [10, 5]), wall('c', [10, 5], [0, 5]), wall('d', [0, 5], [0, 0]), wall('p', [4, 0], [4, 5], false)]
    p.levels[0].openings = [{ id: 'd1', wall: 'p', type: 'door', offset: 4.2, width: 0.8, height: 2, sill: 0 }]
    useStore.setState({ plan: p, design: { ...design(), items: [] } })
    const one = await s().furnish('bed')
    expect(one.added).toBeGreaterThan(2)
    expect(s().design.items.some((i) => i.catalog.startsWith('bed_'))).toBe(true)
    expect(s().history).toHaveLength(1)
    const { checkLevel } = await import('../lib/clearance')
    expect(checkLevel(s().plan!, s().design, 'rdc')).toEqual([])
    // the level: only the living room is still empty
    const before = s().design.items.length
    const all = await s().furnish()
    expect(all.added).toBeGreaterThan(2)
    expect(s().design.items.slice(before).every((i) => i.position[0] > 4)).toBe(true)
    expect((await s().furnish()).added).toBe(0) // nothing left empty
  })
})

describe('furniture of one\'s own', () => {
  beforeEach(() => useStore.setState({ plan: plan(), design: design(), houseId: 'h', history: [], future: [], levelId: 'rdc', placing: null }))

  it('imports a .glb as a catalogue piece of its own size, ready to place, and undoes cleanly', async () => {
    const { BoxGeometry, Mesh, MeshStandardMaterial, Scene } = await import('three')
    const { GLTFExporter } = await import('three/examples/jsm/exporters/GLTFExporter.js')
    const { CATALOG } = await import('../lib/catalog')
    const { inventory } = await import('../lib/inventory')
    const scene = new Scene()
    scene.add(new Mesh(new BoxGeometry(80, 75, 50), new MeshStandardMaterial())) // exported in centimetres
    const glb = await new GLTFExporter().parseAsync(scene, { binary: true }) as ArrayBuffer
    const id = await s().importModel(new File([glb], 'Fauteuil Strandmon.glb'))
    expect(s().placing).toBe(id)
    expect(CATALOG[id]).toMatchObject({ name: 'Fauteuil Strandmon', size: [0.8, 0.75, 0.5], glb: 'models/abc.glb', category: 'Mes modèles' })
    s().addItem(id, [2, 0, 2], 0, false)
    // the rest of the app sees an ordinary piece: the furniture list, the clash check
    expect(inventory(s().plan!, s().design).map((r) => r.item)).toContain('Fauteuil Strandmon')
    expect(issuesOf(s()).size).toBe(0)
    s().undo() // the piece
    s().undo() // the model
    expect(s().design.models ?? {}).toEqual({})
    expect(CATALOG[id]).toBeUndefined()
    s().redo()
    expect(CATALOG[id]).toBeDefined()
  })

  it('removing a model removes the pieces made from it, in one step', async () => {
    const { CATALOG } = await import('../lib/catalog')
    useStore.setState({ design: { ...design(), models: { m1: { name: 'Lampe', file: 'models/m1.glb', size: [0.3, 1.5, 0.3] } } } })
    s().addItem('model:m1', [1, 0, 1], 0, false)
    s().addItem('bed_double', [3, 0, 2], 0, false)
    s().removeModel('m1')
    expect(s().design.items.map((i) => i.catalog)).toEqual(['sofa', 'table', 'bed_double'])
    expect(CATALOG['model:m1']).toBeUndefined()
    s().undo()
    expect(s().design.items.map((i) => i.catalog)).toEqual(['sofa', 'table', 'model:m1', 'bed_double'])
    expect(CATALOG['model:m1']).toBeDefined()
  })
})

describe('the assistant', () => {
  const say = async (sentence: string) => {
    const { understand, run } = await import('../lib/assistant')
    const c = await understand(sentence)
    return c ? run(c) : null
  }
  // a 5 × 4 m living room, walled all round, a window on the south wall
  const walled = () => useStore.setState((st) => {
    const p = structuredClone(st.plan!), l = p.levels[0]
    l.walls = [
      { id: 'w1', from: [0, -0.1], to: [5, -0.1], thickness: 0.2, exterior: true }, { id: 'w2', from: [5.1, 0], to: [5.1, 4], thickness: 0.2, exterior: true },
      { id: 'w3', from: [5, 4.1], to: [0, 4.1], thickness: 0.2, exterior: true }, { id: 'w4', from: [-0.1, 4], to: [-0.1, 0], thickness: 0.2, exterior: true },
    ]
    l.openings = [{ id: 'o1', wall: 'w1', type: 'window', offset: 2.5, width: 1.6, height: 1.2, sill: 0.9 }]
    return { plan: p, design: { ...st.design, items: [] } }
  })

  it('places what is asked, where it is asked, in one undo step', async () => {
    walled()
    expect(await say('canapé 2 m face à la fenêtre')).toMatch(/1 × 3-seat sofa placed/)
    const [sofa] = s().design.items
    expect(sofa.scale[0]).toBeCloseTo(2 / 2.2, 3)
    expect(sofa.position[2]).toBeGreaterThan(2) // against the far wall, looking at the window
    expect(s().selectedId).toBe(sofa.id)
    expect(await say('deux chaises dans le living')).toMatch(/2 × Chair placed/)
    expect(s().design.items).toHaveLength(3)
    await say('annule')
    expect(s().design.items).toHaveLength(1)
  })

  it('removes, restyles and moves the visitor', async () => {
    walled()
    await say('une table basse')
    expect(await say('supprime la table basse')).toMatch(/1 × Coffee table removed/)
    expect(s().design.items).toHaveLength(0)
    expect(await say('style loft')).toMatch(/Loft/)
    expect(s().design.rooms.r1.floor).toBe('concrete')
    await say('va dans le living')
    expect(s().mode).toBe('tour')
  })
})
