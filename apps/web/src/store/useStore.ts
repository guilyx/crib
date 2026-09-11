import { create } from 'zustand'
import { api } from '../lib/api'
import type { Design, DesignItem, HousePlan, Level, OpeningEdit, OpeningType, Room, RoomOverride, SceneMeta, SceneTransform, Vec2, WallEdit } from '../lib/types'
import { effectiveLevel } from '../lib/structure'
import { snapToWall, snaps } from '../lib/snap'
import { CATALOG } from '../lib/catalog'

export type Mode = 'tour' | 'design' | 'plan' | 'capture'
export type Tool = 'select' | 'translate' | 'rotate' | 'scale' | 'measure' | 'wall' | 'opening' | 'room' | 'calibrate'
export type Quality = 'fast' | 'balanced' | 'high'
export type PanelTab = 'rooms' | 'catalog' | 'inspector' | 'scenes' | 'photos' | 'settings'

const EMPTY: Design = { version: 2, items: [], rooms: {}, scenes: {}, walls: {}, addedWalls: [], openings: {}, addedOpenings: [] }

/** designs written before structural editing existed have no wall/opening maps */
const migrate = (d: Partial<Design>): Design => ({ ...EMPTY, ...d, walls: d.walls ?? {}, addedWalls: d.addedWalls ?? [], openings: d.openings ?? {}, addedOpenings: d.addedOpenings ?? [] })
const uid = () => Math.random().toString(36).slice(2, 10)

export interface Spawn { position: [number, number, number]; yaw: number; level: string }

/** One undo step. Plan edits (drawing rooms and walls) and design edits (furniture, finishes,
 *  structural overrides) share a single history so Ctrl+Z means what the user expects. */
interface Snapshot { design: Design; plan: HousePlan | null }

interface State {
  houseId: string | null
  houses: { id: string; name: string; levels?: number }[]
  plan: HousePlan | null
  design: Design
  scenes: SceneMeta[]
  history: Snapshot[]
  future: Snapshot[]
  dirty: boolean
  planDirty: boolean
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
  projectsOpen: boolean
  showCeilings: boolean
  showRoof: boolean
  showExterior: boolean
  showModel: boolean
  showSplats: boolean
  showPhotosInRooms: boolean
  xray: boolean
  lights: 'auto' | 'on' | 'off' // ceiling fittings; auto turns them on as the sun drops
  quality: Quality
  exposure: number
  autoExposure: boolean
  wallDraft: Vec2 | null // first click of the wall tool
  backdropId: string | null // reference drawing being traced in the 2D editor
  generating: boolean // the plan is being read off the drawing
  calibrate: { a: Vec2 | null; b: Vec2 | null } // two points picked on the backdrop to set its scale
  renderMode: boolean // progressive path-traced render of the current view
  renderSamples: number
  renderProgress: number
  renderBusy: boolean
  renderGain: number // metered exposure gain for the path-traced view
  denoise: boolean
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
  addWall: (from: Vec2, to: Vec2, opts?: { thickness?: number; height?: number; exterior?: boolean }) => string
  moveWall: (wallId: string, from: Vec2, to: Vec2) => void
  editOpening: (openingId: string, patch: OpeningEdit) => void
  removeOpening: (openingId: string) => void
  addOpening: (wallId: string, offset: number, type: OpeningType) => string
  addRoom: (polygon: Vec2[], name?: string) => string
  updateRoomPlan: (roomId: string, patch: Partial<Room>) => void
  removeRoom: (roomId: string) => void
  addLevel: () => string
  updateLevel: (levelId: string, patch: Partial<Level>) => void
  removeLevel: (levelId: string) => void
  setDrawing: (id: string, patch: Partial<NonNullable<HousePlan['drawings'][number]['transform']>> & { hidden?: boolean }) => void
  applyCalibration: (realMetres: number) => void
  generateFromDrawing: () => Promise<string>
  createProject: (name: string, copyFrom?: string) => Promise<string>
  renameProject: (name: string) => Promise<void>
  deleteProject: (id: string) => Promise<void>
  resetStructure: () => void
  setScene: (sceneId: string, patch: Partial<SceneTransform>) => void
  undo: () => void
  redo: () => void
  save: () => Promise<void>
  savePlan: () => Promise<void>
  teleport: (levelId: string, position: [number, number, number], yaw?: number) => void
  setMeasure: (p: [number, number, number]) => void
}

let saveTimer: ReturnType<typeof setTimeout> | null = null
let planTimer: ReturnType<typeof setTimeout> | null = null

export const useStore = create<State>((set, get) => {
  const snapshot = (): Snapshot => ({ design: get().design, plan: get().plan })
  const commit = (mutate: (d: Design) => Design) => {
    const { design, history } = get()
    const next = mutate(structuredClone(design))
    set({ design: next, history: [...history.slice(-60), snapshot()], future: [], dirty: true })
    scheduleSave()
  }
  /** One history entry covering a plan change and the design change that must go with it, so a
   *  single undo puts everything back. */
  const commitBoth = (mutatePlan: (p: HousePlan) => void, mutateDesign: (d: Design) => Design) => {
    const { plan, design, history } = get()
    if (!plan) return
    const nextPlan = structuredClone(plan)
    mutatePlan(nextPlan)
    const nextDesign = mutateDesign(structuredClone(design))
    set({ plan: nextPlan, design: nextDesign, history: [...history.slice(-60), snapshot()], future: [], dirty: true, planDirty: true })
    scheduleSave(); schedulePlanSave()
  }
  /** Same, for edits to the building itself (rooms, walls, levels) which live in plan.json. */
  const commitPlan = (mutate: (p: HousePlan) => HousePlan | void) => {
    const { plan, history } = get()
    if (!plan) return
    const draft = structuredClone(plan)
    const next = mutate(draft) ?? draft
    set({ plan: next, history: [...history.slice(-60), snapshot()], future: [], planDirty: true })
    schedulePlanSave()
  }
  const scheduleSave = () => {
    if (saveTimer) clearTimeout(saveTimer)
    saveTimer = setTimeout(() => void get().save(), 1500)
  }
  const schedulePlanSave = () => {
    if (planTimer) clearTimeout(planTimer)
    planTimer = setTimeout(() => void get().savePlan(), 1200)
  }

  return {
    houseId: null, houses: [], plan: null, design: EMPTY, scenes: [], history: [], future: [],
    dirty: false, planDirty: false, saving: false, savedAt: null, error: null,
    mode: 'tour', tool: 'select', levelId: 'etg', selectedId: null, hoverRoomId: null,
    panelTab: 'rooms', projectsOpen: false, panelOpen: typeof window !== 'undefined' ? window.innerWidth > 900 : true,
    showCeilings: true, showRoof: true, showExterior: true, showModel: true, showSplats: false,
    showPhotosInRooms: true, xray: false, lights: 'auto', sun: 0.45,
    quality: (localStorage.getItem('crib:quality') as Quality | null) ?? 'balanced', exposure: 0.85, autoExposure: true, wallDraft: null,
    backdropId: null, calibrate: { a: null, b: null }, generating: false,
    renderMode: false, renderSamples: 500, renderProgress: 0, renderBusy: false, renderGain: 1, denoise: true, spawn: null, placing: null, demo: new URLSearchParams(typeof location !== 'undefined' ? location.search : '').has('demo'), fly: false,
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
      // a brand-new project has no rooms yet: stand in the middle of the site instead of crashing
      const entrance = top.rooms.find((r) => /hall/i.test(r.name)) ?? top.rooms.find((r) => r.type === 'living') ?? top.rooms[0]
      const start: [number, number] = entrance ? centroid(entrance.polygon) : [plan.footprint.width / 2, plan.footprint.depth / 2]
      const c = freeSpot(migrate(design), top.id, start)
      set({
        houseId: id, plan, design: migrate(design), history: [], future: [], dirty: false,
        levelId: top.id, selectedId: null,
        spawn: { level: top.id, position: [c[0], top.elevation + 1.62, c[1]], yaw: 0 },
        // a project that carries a reference drawing opens with it visible, ready to trace
        backdropId: plan.drawings?.[plan.drawings.length - 1]?.id ?? null,
        mode: plan.levels.every((l) => !l.rooms.length) ? 'plan' : get().mode,
        tool: plan.levels.every((l) => !l.rooms.length) ? 'room' : get().tool,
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
        // no name stored: the catalog name is shown (and translated) at render, and the user can
        // still override it per item
        d.items.push({ id, catalog: catalogId, level: get().levelId, position: pos, rotationY, scale: [1, 1, 1] })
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
    /* Structural edits author the plan itself: the building is one source of truth, and
       "what if we knocked this through" is undo (or a duplicated project), not a parallel layer.
       Legacy designs that carry overrides still render — see lib/structure.ts. */
    editWall: (wallId, patch) => commitPlan((p) => {
      for (const l of p.levels) {
        const w = l.walls.find((x) => x.id === wallId)
        if (w) {
          if (patch.thickness !== undefined) w.thickness = patch.thickness
          if (patch.height !== undefined) w.height = patch.height
        }
      }
    }),
    removeWall: (wallId) => {
      commitBoth(
        (p) => {
          for (const l of p.levels) {
            if (!l.walls.some((w) => w.id === wallId)) continue
            l.walls = l.walls.filter((w) => w.id !== wallId)
            l.openings = l.openings.filter((o) => o.wall !== wallId) // openings go with their wall
          }
        },
        // also clear any legacy override so the wall does not come back
        (d) => { delete d.walls[wallId]; d.addedWalls = d.addedWalls.filter((w) => w.id !== wallId); return d },
      )
      if (get().selectedId === `wall:${wallId}`) set({ selectedId: null })
    },
    addWall: (from, to, opts = {}) => {
      const id = `w_${uid()}`
      const levelId = get().levelId
      commitPlan((p) => {
        const l = p.levels.find((x) => x.id === levelId)
        l?.walls.push({ id, from, to, thickness: opts.thickness ?? 0.1, exterior: opts.exterior ?? false, height: opts.height })
      })
      set({ selectedId: `wall:${id}`, panelTab: 'inspector' })
      return id
    },
    /** Move a wall and take the rooms with it: a room's outline and the walls around it are two
     *  views of the same corner, so dragging one must not leave the floor behind. */
    moveWall: (wallId, from, to) => commitPlan((p) => {
      for (const l of p.levels) {
        const w = l.walls.find((x) => x.id === wallId)
        if (!w) continue
        const moves: [Vec2, Vec2][] = [[w.from, from], [w.to, to]]
        w.from = from
        w.to = to
        for (const [old, next] of moves) {
          if (Math.hypot(old[0] - next[0], old[1] - next[1]) < 1e-9) continue
          for (const room of l.rooms) {
            for (const pt of room.polygon) {
              if (Math.hypot(pt[0] - old[0], pt[1] - old[1]) < 0.02) { pt[0] = next[0]; pt[1] = next[1] }
            }
          }
          // other walls that shared the corner keep sharing it
          for (const other of l.walls) {
            if (other.id === wallId) continue
            for (const end of ['from', 'to'] as const) {
              if (Math.hypot(other[end][0] - old[0], other[end][1] - old[1]) < 0.02) other[end] = [next[0], next[1]]
            }
          }
        }
      }
    }),
    editOpening: (openingId, patch) => commitPlan((p) => {
      for (const l of p.levels) {
        const o = l.openings.find((x) => x.id === openingId)
        if (o) Object.assign(o, patch)
      }
    }),
    removeOpening: (openingId) => {
      commitBoth(
        (p) => { for (const l of p.levels) l.openings = l.openings.filter((o) => o.id !== openingId) },
        (d) => { delete d.openings[openingId]; d.addedOpenings = d.addedOpenings.filter((o) => o.id !== openingId); return d },
      )
      if (get().selectedId === `opening:${openingId}`) set({ selectedId: null })
    },
    addOpening: (wallId, offset, type) => {
      const id = `o_${uid()}`
      const spec: Record<string, { width: number; height: number; sill: number }> = {
        door: { width: 0.83, height: 2.04, sill: 0 },
        french: { width: 1.4, height: 2.15, sill: 0 },
        window: { width: 1.2, height: 1.15, sill: 0.95 },
        garage: { width: 2.4, height: 2.0, sill: 0 },
        glassblock: { width: 0.6, height: 0.6, sill: 1.2 },
        hatch: { width: 0.9, height: 2.1, sill: 0 },
      }
      const s0 = spec[type] ?? spec.door
      commitPlan((p) => {
        for (const l of p.levels) {
          if (l.walls.some((w) => w.id === wallId)) l.openings.push({ id, wall: wallId, type, offset, ...s0 })
        }
      })
      set({ selectedId: `opening:${id}`, panelTab: 'inspector' })
      return id
    },
    // ---- rooms and levels ------------------------------------------------------------------
    addRoom: (polygon, name) => {
      const id = `r_${uid()}`
      const levelId = get().levelId
      commitPlan((p) => {
        const l = p.levels.find((x) => x.id === levelId)
        if (!l) return
        l.rooms.push({ id, name: name ?? `Pièce ${l.rooms.length + 1}`, type: 'living', polygon, floor: 'parquet', wallColor: '#efeae2', ceiling: true })
      })
      set({ selectedId: `room:${id}`, panelTab: 'inspector' })
      return id
    },
    updateRoomPlan: (roomId, patch) => commitPlan((p) => {
      for (const l of p.levels) {
        const r = l.rooms.find((x) => x.id === roomId)
        if (r) Object.assign(r, patch)
      }
    }),
    removeRoom: (roomId) => {
      commitPlan((p) => { for (const l of p.levels) l.rooms = l.rooms.filter((r) => r.id !== roomId) })
      if (get().selectedId === `room:${roomId}`) set({ selectedId: null })
    },
    addLevel: () => {
      const id = `lvl_${uid()}`
      commitPlan((p) => {
        const top = p.levels[p.levels.length - 1]
        p.levels.push({
          id, name: `Niveau ${p.levels.length + 1}`,
          elevation: top ? top.elevation + top.height + top.slab : 0,
          height: top?.height ?? 2.5, slab: top?.slab ?? 0.2,
          rooms: [], walls: [], openings: [], stairs: [], floorHoles: [],
        })
      })
      set({ levelId: id })
      return id
    },
    updateLevel: (levelId, patch) => commitPlan((p) => {
      const l = p.levels.find((x) => x.id === levelId)
      if (!l) return
      Object.assign(l, patch)
      // keep the stack consistent: levels sit on top of each other
      let y = p.levels[0].elevation
      for (const lv of p.levels) { lv.elevation = y; y += lv.height + lv.slab }
    }),
    removeLevel: (levelId) => {
      const { plan } = get()
      if (!plan || plan.levels.length <= 1) return
      commitPlan((p) => { p.levels = p.levels.filter((l) => l.id !== levelId) })
      const left = get().plan?.levels[0]
      if (left) set({ levelId: left.id })
    },
    setDrawing: (id, patch) => commitPlan((p) => {
      const d = p.drawings.find((x) => x.id === id)
      if (!d) return
      if (patch.hidden !== undefined) d.hidden = patch.hidden
      const t = d.transform ?? { x: 0, y: 0, scale: 0.01, rotation: 0, opacity: 0.6 }
      d.transform = { ...t, ...patch }
    }),
    /** Two clicks on the backdrop plus the real distance between them fix its scale. */
    applyCalibration: (realMetres) => {
      const { calibrate, backdropId, plan } = get()
      const d = plan?.drawings.find((x) => x.id === backdropId)
      if (!calibrate.a || !calibrate.b || !d || realMetres <= 0) return
      const shown = Math.hypot(calibrate.b[0] - calibrate.a[0], calibrate.b[1] - calibrate.a[1])
      if (shown < 1e-6) return
      const k = realMetres / shown
      const t = d.transform ?? { x: 0, y: 0, scale: 0.01, rotation: 0, opacity: 0.6 }
      // scale about the first picked point so it stays put under the cursor
      get().setDrawing(d.id, {
        scale: t.scale * k,
        x: calibrate.a[0] - (calibrate.a[0] - t.x) * k,
        y: calibrate.a[1] - (calibrate.a[1] - t.y) * k,
      })
      set({ calibrate: { a: null, b: null }, tool: 'select' })
    },
    /** Read the calibrated reference drawing and lay the level out from it, in one undo step. */
    generateFromDrawing: async () => {
      const { houseId, plan, backdropId, levelId } = get()
      const d = plan?.drawings.find((x) => x.id === backdropId)
      if (!houseId || !plan || !d?.transform) return 'calibrez d’abord le plan de référence'
      set({ generating: true })
      try {
        const r = await api.vectorize(houseId, {
          drawing: d.id, metresPerPx: d.transform.scale, origin: [d.transform.x, d.transform.y],
        })
        commitPlan((p) => {
          const l = p.levels.find((x) => x.id === levelId)
          if (!l) return
          l.walls = r.walls as Level['walls']
          l.rooms = r.rooms as Level['rooms']
          l.openings = r.openings as Level['openings']
        })
        set({ selectedId: null })
        return r.notes.join(' · ')
      } catch (e) {
        set({ error: (e as Error).message })
        return (e as Error).message
      } finally {
        set({ generating: false })
      }
    },
    // ---- projects --------------------------------------------------------------------------
    createProject: async (name, copyFrom) => {
      const r = await api.createHouse({ name, copyFrom })
      set({ houses: await api.houses() })
      await get().loadHouse(r.id)
      return r.id
    },
    renameProject: async (name) => {
      const id = get().houseId
      if (!id) return
      await api.renameHouse(id, name)
      set({ houses: await api.houses(), plan: get().plan ? { ...get().plan!, name } : null })
    },
    deleteProject: async (id) => {
      await api.deleteHouse(id)
      const houses = await api.houses()
      set({ houses })
      if (get().houseId === id && houses[0]) await get().loadHouse(houses[0].id)
      else if (!houses.length) set({ houseId: null, plan: null })
    },
    resetStructure: () => commit((d) => ({ ...d, walls: {}, addedWalls: [], openings: {}, addedOpenings: [] })),
    undo: () => {
      const { history, future } = get()
      if (!history.length) return
      const prev = history[history.length - 1]
      set({ ...prev, history: history.slice(0, -1), future: [snapshot(), ...future], dirty: true, planDirty: true })
      scheduleSave(); schedulePlanSave()
    },
    redo: () => {
      const { history, future } = get()
      if (!future.length) return
      const next = future[0]
      set({ ...next, future: future.slice(1), history: [...history, snapshot()], dirty: true, planDirty: true })
      scheduleSave(); schedulePlanSave()
    },
    savePlan: async () => {
      const { houseId, plan } = get()
      if (!houseId || !plan) return
      try {
        await api.savePlan(houseId, plan)
        set({ planDirty: false, error: null })
      } catch (e) {
        set({ error: `plan non enregistré : ${(e as Error).message}` })
      }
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
