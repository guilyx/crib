import { create } from 'zustand'
import { api } from '../lib/api'
import type { Design, DesignItem, HousePlan, OpeningEdit, OpeningType, RoomOverride, SceneMeta, SceneTransform, Vec2, WallEdit } from '../lib/types'
import { effectiveLevel } from '../lib/structure'
import { snapToWall, snaps } from '../lib/snap'
import { CATALOG } from '../lib/catalog'

export type Mode = 'tour' | 'design' | 'plan' | 'capture'
export type Tool = 'select' | 'translate' | 'rotate' | 'scale' | 'measure' | 'wall' | 'opening'
export type Quality = 'fast' | 'balanced' | 'high'
export type PanelTab = 'rooms' | 'catalog' | 'inspector' | 'scenes' | 'photos' | 'settings'

const EMPTY: Design = { version: 2, items: [], rooms: {}, scenes: {}, walls: {}, addedWalls: [], openings: {}, addedOpenings: [] }

/** designs written before structural editing existed have no wall/opening maps */
const migrate = (d: Partial<Design>): Design => ({ ...EMPTY, ...d, walls: d.walls ?? {}, addedWalls: d.addedWalls ?? [], openings: d.openings ?? {}, addedOpenings: d.addedOpenings ?? [] })
const uid = () => Math.random().toString(36).slice(2, 10)

export interface Spawn { position: [number, number, number]; yaw: number; level: string }

interface State {
  houseId: string | null
  houses: { id: string; name: string }[]
  plan: HousePlan | null
  design: Design
  scenes: SceneMeta[]
  history: Design[]
  future: Design[]
  dirty: boolean
  saving: boolean
  savedAt: number | null
  error: string | null

  // ui
  mode: Mode
  tool: Tool
  levelId: string
  selectedId: string | null
  hoverRoomId: string | null
  panelTab: PanelTab
  panelOpen: boolean
  showCeilings: boolean
  showRoof: boolean
  showExterior: boolean
  showModel: boolean
  showSplats: boolean
  showPhotosInRooms: boolean
  xray: boolean
  quality: Quality
  exposure: number
  autoExposure: boolean
  wallDraft: Vec2 | null // first click of the wall tool
  renderMode: boolean // progressive path-traced render of the current view
  renderSamples: number
  renderProgress: number
  renderBusy: boolean
  renderGain: number // metered exposure gain for the path-traced view
  sun: number // 0..1 time of day
  spawn: Spawn | null
  placing: string | null // catalog id being placed by clicking on a floor
  demo: boolean // cinematic auto-tour (?demo)
  fly: boolean // free camera in tour mode (no floor snapping / wall collision)
  measure: { a: [number, number, number] | null; b: [number, number, number] | null }
  pointerLocked: boolean

  // actions
  init: () => Promise<void>
  loadHouse: (id: string) => Promise<void>
  refreshScenes: () => Promise<void>
  setMode: (m: Mode) => void
  setTool: (t: Tool) => void
  setLevel: (id: string) => void
  select: (id: string | null) => void
  setHoverRoom: (id: string | null) => void
  setPanel: (tab: PanelTab, open?: boolean) => void
  togglePanel: () => void
  set: (patch: Partial<State>) => void
  addItem: (catalogId: string, position: [number, number, number], rotationY?: number, snapWalls?: boolean) => string
  alignToWall: (itemId: string) => void
  updateItem: (id: string, patch: Partial<DesignItem>) => void
  removeItem: (id: string) => void
  duplicateItem: (id: string) => void
  setRoom: (roomId: string, patch: RoomOverride) => void
  editWall: (wallId: string, patch: WallEdit) => void
  removeWall: (wallId: string) => void
  addWall: (from: Vec2, to: Vec2, opts?: { thickness?: number; height?: number }) => string
  editOpening: (openingId: string, patch: OpeningEdit) => void
  removeOpening: (openingId: string) => void
  addOpening: (wallId: string, offset: number, type: OpeningType) => string
  resetStructure: () => void
  setScene: (sceneId: string, patch: Partial<SceneTransform>) => void
  undo: () => void
  redo: () => void
  save: () => Promise<void>
  teleport: (levelId: string, position: [number, number, number], yaw?: number) => void
  setMeasure: (p: [number, number, number]) => void
}

let saveTimer: ReturnType<typeof setTimeout> | null = null

export const useStore = create<State>((set, get) => {
  const commit = (mutate: (d: Design) => Design) => {
    const { design, history } = get()
    const next = mutate(structuredClone(design))
    set({ design: next, history: [...history.slice(-60), design], future: [], dirty: true })
    scheduleSave()
  }
  const scheduleSave = () => {
    if (saveTimer) clearTimeout(saveTimer)
    saveTimer = setTimeout(() => void get().save(), 1500)
  }

  return {
    houseId: null, houses: [], plan: null, design: EMPTY, scenes: [], history: [], future: [],
    dirty: false, saving: false, savedAt: null, error: null,
    mode: 'tour', tool: 'select', levelId: 'etg', selectedId: null, hoverRoomId: null,
    panelTab: 'rooms', panelOpen: typeof window !== 'undefined' ? window.innerWidth > 900 : true,
    showCeilings: true, showRoof: true, showExterior: true, showModel: true, showSplats: false,
    showPhotosInRooms: true, xray: false, sun: 0.45,
    quality: (localStorage.getItem('crib:quality') as Quality | null) ?? 'balanced', exposure: 0.85, autoExposure: true, wallDraft: null,
    renderMode: false, renderSamples: 320, renderProgress: 0, renderBusy: false, renderGain: 1, spawn: null, placing: null, demo: new URLSearchParams(typeof location !== 'undefined' ? location.search : '').has('demo'), fly: false,
    measure: { a: null, b: null }, pointerLocked: false,

    init: async () => {
      try {
        const houses = await api.houses()
        set({ houses })
        const wanted = new URLSearchParams(location.search).get('house') ?? localStorage.getItem('crib:house') ?? houses[0]?.id
        if (wanted) await get().loadHouse(wanted)
        const m = new URLSearchParams(location.search).get('mode') as Mode | null
        if (m && ['tour', 'design', 'plan', 'capture'].includes(m)) get().setMode(m)
        const lv = new URLSearchParams(location.search).get('level')
        if (lv && get().plan?.levels.some((l) => l.id === lv)) get().setLevel(lv)
        if (new URLSearchParams(location.search).get('model') === '0') set({ showModel: false, showExterior: false, showRoof: false, fly: true })
        const sp = new URLSearchParams(location.search).get('spawn')?.split(',').map(Number)
        if (sp && sp.length >= 3 && sp.every((n) => !Number.isNaN(n))) set({ spawn: { level: get().levelId, position: [sp[0], sp[1], sp[2]], yaw: sp[3] ?? 0 } })
      } catch (e) {
        set({ error: `API unreachable — start the backend with "pnpm api" (${(e as Error).message})` })
      }
    },

    loadHouse: async (id) => {
      const plan = await api.plan(id)
      let design: Design
      try {
        design = migrate(await api.design(id))
      } catch {
        design = EMPTY
      }
      const local = localStorage.getItem(`crib:design:${id}`)
      if (local) {
        const ld = JSON.parse(local) as Design
        if ((ld.savedAt ?? 0) > (design.savedAt ?? 0)) design = migrate(ld)
      }
      localStorage.setItem('crib:house', id)
      const top = plan.levels[plan.levels.length - 1]
      const entrance = top.rooms.find((r) => /hall/i.test(r.name)) ?? top.rooms.find((r) => r.type === 'living') ?? top.rooms[0]
      const c = freeSpot(migrate(design), top.id, centroid(entrance.polygon))
      set({
        houseId: id, plan, design: migrate(design), history: [], future: [], dirty: false,
        levelId: top.id, selectedId: null,
        spawn: { level: top.id, position: [c[0], top.elevation + 1.62, c[1]], yaw: 0 },
      })
      await get().refreshScenes()
    },

    refreshScenes: async () => {
      const id = get().houseId
      if (!id) return
      try { set({ scenes: await api.scenes(id) }) } catch { /* ignore */ }
    },

    setMode: (mode) => set({ mode, selectedId: mode === 'tour' ? null : get().selectedId, panelOpen: mode === 'capture' ? true : get().panelOpen }),
    setTool: (tool) => set({ tool, measure: { a: null, b: null }, wallDraft: null }),
    setLevel: (levelId) => set({ levelId }),
    select: (selectedId) => set({ selectedId, panelTab: selectedId ? 'inspector' : get().panelTab }),
    setHoverRoom: (hoverRoomId) => set({ hoverRoomId }),
    setPanel: (panelTab, open = true) => set({ panelTab, panelOpen: open }),
    togglePanel: () => set({ panelOpen: !get().panelOpen }),
    set: (patch) => set(patch),

    addItem: (catalogId, position, rotationY = 0, snapWalls = true) => {
      const id = uid()
      const entry = CATALOG[catalogId]
      let pos = position
      if (snapWalls && entry && snaps(catalogId)) {
        const { plan, design, levelId } = get()
        const walls = plan ? effectiveLevel(plan, design, levelId).walls : []
        const s = snapToWall(walls, position[0], position[2], entry.size[2])
        if (s) { pos = [s.position[0], position[1], s.position[1]]; rotationY = s.rotationY }
      }
      commit((d) => {
        d.items.push({ id, catalog: catalogId, level: get().levelId, position: pos, rotationY, scale: [1, 1, 1], name: entry?.name })
        return d
      })
      set({ selectedId: id, panelTab: 'inspector' })
      return id
    },
    updateItem: (id, patch) => commit((d) => {
      const it = d.items.find((i) => i.id === id)
      if (it) Object.assign(it, patch)
      return d
    }),
    removeItem: (id) => {
      commit((d) => ({ ...d, items: d.items.filter((i) => i.id !== id) }))
      if (get().selectedId === id) set({ selectedId: null })
    },
    duplicateItem: (id) => {
      const src = get().design.items.find((i) => i.id === id)
      if (!src) return
      const nid = uid()
      commit((d) => {
        d.items.push({ ...structuredClone(src), id: nid, position: [src.position[0] + 0.6, src.position[1], src.position[2] + 0.6] })
        return d
      })
      set({ selectedId: nid })
    },
    alignToWall: (itemId) => {
      const { plan, design, levelId } = get()
      const it = design.items.find((i) => i.id === itemId)
      const entry = it && CATALOG[it.catalog]
      if (!it || !entry || !plan) return
      const walls = effectiveLevel(plan, design, it.level || levelId).walls
      const s = snapToWall(walls, it.position[0], it.position[2], entry.size[2] * it.scale[2], 3.0)
      if (!s) return
      get().updateItem(itemId, { position: [s.position[0], it.position[1], s.position[1]], rotationY: s.rotationY })
    },
    setRoom: (roomId, patch) => commit((d) => {
      d.rooms[roomId] = { ...(d.rooms[roomId] ?? {}), ...patch }
      return d
    }),
    setScene: (sceneId, patch) => commit((d) => {
      const prev: Partial<SceneTransform> = d.scenes[sceneId] ?? {}
      d.scenes[sceneId] = { position: [0, 0, 0], rotation: [0, 0, 0], scale: 1, visible: true, ...prev, ...patch }
      return d
    }),
    editWall: (wallId, patch) => commit((d) => {
      d.walls[wallId] = { ...(d.walls[wallId] ?? {}), ...patch }
      return d
    }),
    removeWall: (wallId) => {
      commit((d) => {
        // a wall added in the design is deleted outright; a surveyed one is marked removed
        if (d.addedWalls.some((w) => w.id === wallId)) {
          d.addedWalls = d.addedWalls.filter((w) => w.id !== wallId)
          delete d.walls[wallId]
        } else {
          d.walls[wallId] = { ...(d.walls[wallId] ?? {}), removed: true }
        }
        // openings in that wall go with it
        d.addedOpenings = d.addedOpenings.filter((o) => o.wall !== wallId)
        return d
      })
      if (get().selectedId === `wall:${wallId}`) set({ selectedId: null })
    },
    addWall: (from, to, opts = {}) => {
      const id = `w_${uid()}`
      const level = get().levelId
      commit((d) => {
        d.addedWalls.push({ id, level, from, to, thickness: opts.thickness ?? 0.1, exterior: false, height: opts.height })
        return d
      })
      set({ selectedId: `wall:${id}`, panelTab: 'inspector' })
      return id
    },
    editOpening: (openingId, patch) => commit((d) => {
      d.openings[openingId] = { ...(d.openings[openingId] ?? {}), ...patch }
      return d
    }),
    removeOpening: (openingId) => {
      commit((d) => {
        if (d.addedOpenings.some((o) => o.id === openingId)) {
          d.addedOpenings = d.addedOpenings.filter((o) => o.id !== openingId)
          delete d.openings[openingId]
        } else {
          d.openings[openingId] = { ...(d.openings[openingId] ?? {}), removed: true }
        }
        return d
      })
      if (get().selectedId === `opening:${openingId}`) set({ selectedId: null })
    },
    addOpening: (wallId, offset, type) => {
      const id = `o_${uid()}`
      const level = get().levelId
      const spec: Record<string, { width: number; height: number; sill: number }> = {
        door: { width: 0.83, height: 2.04, sill: 0 },
        french: { width: 1.4, height: 2.15, sill: 0 },
        window: { width: 1.2, height: 1.15, sill: 0.95 },
        garage: { width: 2.4, height: 2.0, sill: 0 },
        glassblock: { width: 0.6, height: 0.6, sill: 1.2 },
        hatch: { width: 0.7, height: 0.7, sill: 0 },
      }
      const s0 = spec[type] ?? spec.door
      commit((d) => {
        d.addedOpenings.push({ id, level, wall: wallId, type, offset, ...s0 })
        return d
      })
      set({ selectedId: `opening:${id}`, panelTab: 'inspector' })
      return id
    },
    resetStructure: () => commit((d) => ({ ...d, walls: {}, addedWalls: [], openings: {}, addedOpenings: [] })),
    undo: () => {
      const { history, design, future } = get()
      if (!history.length) return
      set({ design: history[history.length - 1], history: history.slice(0, -1), future: [design, ...future], dirty: true })
      scheduleSave()
    },
    redo: () => {
      const { history, design, future } = get()
      if (!future.length) return
      set({ design: future[0], future: future.slice(1), history: [...history, design], dirty: true })
      scheduleSave()
    },
    save: async () => {
      const { houseId, design } = get()
      if (!houseId) return
      const stamped = { ...design, savedAt: Date.now() / 1000 }
      localStorage.setItem(`crib:design:${houseId}`, JSON.stringify(stamped))
      set({ saving: true })
      try {
        await api.saveDesign(houseId, stamped)
        set({ dirty: false, savedAt: stamped.savedAt, error: null })
      } catch (e) {
        set({ error: `save failed: ${(e as Error).message}` })
      } finally {
        set({ saving: false })
      }
    },
    teleport: (levelId, position, yaw = 0) => {
      const [x, z] = freeSpot(get().design, levelId, [position[0], position[2]])
      set({ levelId, spawn: { level: levelId, position: [x, position[1], z], yaw }, mode: 'tour' })
    },
    setMeasure: (p) => {
      const m = get().measure
      if (!m.a || (m.a && m.b)) set({ measure: { a: p, b: null } })
      else set({ measure: { a: m.a, b: p } })
    },
  }
})

/** Nudge a point out of any furniture footprint so the visitor never spawns inside a sofa. */
export function freeSpot(design: Design, levelId: string, p: [number, number]): [number, number] {
  const items = design.items.filter((i) => i.level === levelId)
  const hit = (x: number, z: number) => items.some((i) => {
    const e = CATALOG[i.catalog]
    if (!e) return false
    const r = Math.max(e.size[0] * i.scale[0], e.size[2] * i.scale[2]) / 2 + 0.3
    return Math.hypot(i.position[0] - x, i.position[2] - z) < r && e.size[1] * i.scale[1] > 0.3
  })
  if (!hit(p[0], p[1])) return p
  for (let r = 0.4; r <= 2.4; r += 0.4) for (let a = 0; a < Math.PI * 2; a += Math.PI / 6) {
    const x = p[0] + Math.cos(a) * r, z = p[1] + Math.sin(a) * r
    if (!hit(x, z)) return [x, z]
  }
  return p
}

export function centroid(poly: [number, number][]): [number, number] {
  let x = 0, y = 0
  for (const p of poly) { x += p[0]; y += p[1] }
  return [x / poly.length, y / poly.length]
}

export function pointInPoly(p: [number, number], poly: [number, number][]) {
  let inside = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j]
    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) inside = !inside
  }
  return inside
}

/** effective room props after design overrides */
export function useRoom(levelId: string, roomId: string) {
  return useStore((s) => {
    const level = s.plan?.levels.find((l) => l.id === levelId)
    const room = level?.rooms.find((r) => r.id === roomId)
    return room ? { ...room, ...(s.design.rooms[roomId] ?? {}) } : null
  })
}

/** effective walls + openings of a level after structural edits */
export function useLevelStructure(levelId: string) {
  const plan = useStore((s) => s.plan)
  const design = useStore((s) => s.design)
  return plan ? effectiveLevel(plan, design, levelId) : null
}
