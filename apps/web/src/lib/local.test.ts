import { describe, expect, it, vi } from 'vitest'

// the worker cannot start in a test DOM: stand in for it and check what it is handed
vi.mock('./vectorize', () => ({
  vectorizeInWorker: vi.fn(async (blob: Blob, opts: { metresPerPx: number; origin?: [number, number] }) =>
    ({ walls: [], rooms: [], openings: [], notes: [`${blob.size} bytes`, `${opts.metresPerPx} m/px`, String(opts.origin)] })),
}))
import { createLocalApi, localFileUrl, type KV } from './local'
import { samplePlan, sampleDesign } from './sample'
import { effectiveLevel } from './structure'
import { CATALOG } from './catalog'
import { pointInPoly, polyArea } from './geometry'

function memoryKV(): KV {
  const data = { houses: new Map<string, unknown>(), files: new Map<string, unknown>() }
  return {
    // files are kept as they are, documents copied the way IndexedDB copies them
    get: async <T>(s: 'houses' | 'files', k: string) => (s === 'files' ? data[s].get(k) : structuredClone(data[s].get(k))) as T | undefined,
    put: async (s, k, v) => { data[s].set(k, s === 'files' ? v : structuredClone(v)) },
    del: async (s, k) => { data[s].delete(k) },
    keys: async (s, prefix = '') => [...data[s].keys()].filter((k) => k.startsWith(prefix)),
  }
}

describe('projects kept in the browser', () => {
  it('creates, lists, saves, renames, copies and deletes projects', async () => {
    const api = createLocalApi(memoryKV())
    const a = await api.createHouse({ name: 'Mon Appart', levelName: 'RDC' })
    expect(a.id).toBe('mon-appart')
    // names are unique ids, like on the server
    expect((await api.createHouse({ name: 'Mon appart' })).id).toBe('mon-appart-2')
    const plan = await api.plan(a.id)
    expect(plan.levels[0].name).toBe('RDC')
    await api.savePlan(a.id, { ...plan, footprint: { width: 20, depth: 9 } })
    await api.saveDesign(a.id, { ...sampleDesign(), savedAt: 5 })
    expect((await api.plan(a.id)).footprint.width).toBe(20)
    expect((await api.design(a.id)).items.length).toBeGreaterThan(5)
    await api.renameHouse(a.id, 'Chez moi')
    const copy = await api.createHouse({ name: 'Copie', copyFrom: a.id })
    expect((await api.plan(copy.id)).name).toBe('Copie')
    expect((await api.design(copy.id)).savedAt).toBe(5)
    await api.deleteHouse(a.id)
    expect((await api.houses()).map((h) => h.name)).toEqual(['Copie', 'Mon appart'])
    await expect(api.plan(a.id)).rejects.toThrow()
  })

  it('keeps drawings as files', async () => {
    const api = createLocalApi(memoryKV())
    const { id } = await api.createHouse({ name: 'p' })
    const png = new window.File([new Uint8Array([1, 2, 3])], 'plan agence.png', { type: 'image/png' })
    const notes = new window.File(['x'], 'notes.txt', { type: 'text/plain' })
    const { saved } = await api.uploadDrawings(id, [png, notes])
    expect(saved).toHaveLength(1) // only images
    expect(saved[0].file).toBe('plans/plan_agence.png')
    expect((await api.plan(id)).drawings.map((d) => d.file)).toEqual(['plans/plan_agence.png'])
    expect(localFileUrl(id, saved[0].file)).toMatch(/^blob:/)
    // re-importing the same file replaces it instead of listing it twice
    await api.uploadDrawings(id, [png])
    expect((await api.plan(id)).drawings).toHaveLength(1)
  })

  it('reads a drawing in the browser, from the stored file', async () => {
    const api = createLocalApi(memoryKV())
    const { id } = await api.createHouse({ name: 'p' })
    const png = new window.File([new Uint8Array(7)], 'plan.png', { type: 'image/png' })
    const { saved } = await api.uploadDrawings(id, [png])
    const r = await api.vectorize(id, { drawing: saved[0].id, metresPerPx: 0.01, origin: [1, 2] })
    expect(r.notes).toEqual(['7 bytes', '0.01 m/px', '1,2'])
    await expect(api.vectorize(id, { drawing: 'nope', metresPerPx: 0.01, origin: [0, 0] })).rejects.toThrow(/not found/)
  })

  it('keeps furniture models as files, and only real .glb ones', async () => {
    const api = createLocalApi(memoryKV())
    const { id } = await api.createHouse({ name: 'M' })
    await expect(api.uploadModel(id, new File(['<html>'], 'x.glb'))).rejects.toThrow(/glb/)
    const { file } = await api.uploadModel(id, new File([new Uint8Array([0x67, 0x6c, 0x54, 0x46, 2, 0, 0, 0])], 'chair.glb'))
    expect(file).toMatch(/^models\/[a-z0-9]+\.glb$/)
    expect(localFileUrl(id, file)).toMatch(/^blob:/)
  })

  it('says plainly what needs the server', async () => {
    const api = createLocalApi(memoryKV())
    expect(await api.scenes()).toEqual([])
    await expect(api.reconstruct()).rejects.toThrow(/server/)
  })
})

describe('sample house', () => {
  const plan = samplePlan('s', 'Sample')
  const level = plan.levels[0]
  const design = sampleDesign()
  it('is a closed, consistent building', () => {
    expect(level.rooms).toHaveLength(6)
    const total = level.rooms.reduce((a, r) => a + polyArea(r.polygon), 0)
    expect(total).toBeCloseTo(80, 5) // the rooms tile the 10 × 8 m footprint
    const walls = new Set(level.walls.map((w) => w.id))
    for (const o of level.openings) {
      expect(walls.has(o.wall)).toBe(true)
      const w = level.walls.find((x) => x.id === o.wall)!
      const len = Math.hypot(w.to[0] - w.from[0], w.to[1] - w.from[1])
      expect(o.offset - o.width / 2).toBeGreaterThan(0)
      expect(o.offset + o.width / 2).toBeLessThan(len)
    }
  })
  it('has every piece of furniture inside a room, from the catalogue', () => {
    for (const it of design.items) {
      expect(CATALOG[it.catalog], it.catalog).toBeDefined()
      expect(level.rooms.some((r) => pointInPoly([it.position[0], it.position[2]], r.polygon)), it.catalog).toBe(true)
    }
    expect(effectiveLevel(plan, design, level.id).walls).toHaveLength(level.walls.length)
  })
})
