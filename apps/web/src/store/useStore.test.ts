import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Design, HousePlan } from '../lib/types'
import type { LiveMessage } from '../lib/live'

const saves: { kind: 'design' | 'plan'; body: unknown }[] = []
let release: (() => void)[] = []
vi.mock('../lib/api', () => ({
  api: {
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

const { useStore, startSpot, attachLive } = await import('./useStore')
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
