import { create } from 'zustand'
import type * as THREE from 'three'
import { useShallow } from 'zustand/react/shallow'
import { applyPatches, enablePatches, produceWithPatches, type Draft, type Patch } from 'immer'
import { api, backendKind, detectBackend } from '../lib/api'
import { connectLive, type Live, type LiveMessage } from '../lib/live'
import type { Design, DesignItem, HousePlan, Level, OpeningEdit, OpeningType, Room, RoomOverride, RoomType, SceneMeta, SceneTransform, Vec2, WallEdit } from '../lib/types'
import { effectiveLevel } from '../lib/structure'
import { snapToWall, snaps } from '../lib/snap'
import { CATALOG, syncModels, type Category } from '../lib/catalog'
import { t } from '../lib/i18n'
import { decodeShare, sharedIn } from '../lib/share'
import { drawStair, stairwell } from '../lib/stairs'
import { checkLevel, type Issue } from '../lib/clearance'
import { pointInPoly, polyArea } from '../lib/geometry'
import { blankPlan } from '../lib/blank'
import { nameRooms } from '../lib/styles'

/** Where a piece of each category usually goes, when no room is named. */
const ROOM_FOR: Partial<Record<Category, RoomType>> = {
  'Chambre': 'bedroom', 'Salon': 'living', 'Salle à manger': 'living', 'Cuisine': 'kitchen', 'Salle de bain': 'bathroom', 'Bureau': 'bedroom', 'Extérieur': 'outdoor',
}

export type Mode = 'tour' | 'design' | 'plan' | 'capture'
export type Tool = 'select' | 'translate' | 'rotate' | 'scale' | 'measure' | 'wall' | 'opening' | 'room' | 'stair' | 'calibrate'
export type Quality = 'fast' | 'balanced' | 'high'
export type PanelTab = 'rooms' | 'catalog' | 'inspector' | 'scenes' | 'photos' | 'settings'

const EMPTY: Design = { version: 2, items: [], rooms: {}, scenes: {}, walls: {}, addedWalls: [], openings: {}, addedOpenings: [] }

/** designs written before structural editing existed have no wall/opening maps */
const migrate = (d: Partial<Design>): Design => ({ ...EMPTY, ...d, walls: d.walls ?? {}, addedWalls: d.addedWalls ?? [], openings: d.openings ?? {}, addedOpenings: d.addedOpenings ?? [] })
const uid = () => Math.random().toString(36).slice(2, 10)

export interface Spawn {
  position: [number, number, number]; yaw: number; level: string
  /** chosen by the app rather than the user: worked out again on entering the tour, since the
   *  plan may have changed since (a project that started empty and was then traced) */
  auto?: boolean
}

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
  /** furniture picked together (Shift/Ctrl+click, box select, Ctrl+A); holds selectedId too */
  multi: string[]
  hoverRoomId: string | null
  panelTab: PanelTab
  panelOpen: boolean
  projectsOpen: boolean
  shortcutsOpen: boolean
  /** the command bar (/ or Ctrl+K) and the AI restyle panel */
  assistantOpen: boolean
  restyleOpen: boolean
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
  /** other people with this project open right now (live editing, crib server only) */
  peers: number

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
  /** Copy furniture; the copy survives a project switch, so it can be pasted elsewhere. */
  copyItems: (ids: string[]) => void
  /** Paste the copied pieces on the current level. Returns false when there is nothing to paste. */
  pasteItem: () => boolean
  /** Pick several pieces at once; the last is the one the inspector shows. */
  selectMany: (ids: string[]) => void
  /** Add a piece to the selection, or take it out of it (Shift/Ctrl+click). */
  toggleSelect: (id: string) => void
  /** Several pieces changed as one undo step: a group moved, turned or lined up. */
  updateItems: (patches: Record<string, Partial<DesignItem>>) => void
  removeItems: (ids: string[]) => void
  duplicateItems: (ids: string[]) => void
  /** A straight flight from a to b on the current level, with its opening in the floor above. */
  addStair: (a: Vec2, b: Vec2) => string | null
  removeStair: (id: string) => void
  setRoom: (roomId: string, patch: RoomOverride) => void
  /** several rooms at once (a style applied to a level), as one undo step */
  setRooms: (patches: Record<string, RoomOverride>) => void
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
  /** A furnished sample house, for a first look without drawing anything. */
  createSample: () => Promise<string>
  /** A project exported as .json (plan + design), from this or another machine, or a room
   *  scanned with an iPhone (Apple RoomPlan export). */
  importProject: (file: Blob) => Promise<string>
  /** A furniture model of one's own (.glb): measured, stored with the project, added to the
   *  catalogue, and picked up for placing. Returns its catalogue id. */
  importModel: (file: File) => Promise<string>
  /** Drop an imported model and every piece made from it, in one undo step. */
  removeModel: (id: string) => void
  /** Lay furniture out by room type, in one room or every empty room of the level: one undo step. */
  furnish: (roomId?: string) => Promise<{ added: number; skipped: string[] }>
  /** `qty` of one piece where each fits best, in the room asked for or the biggest that suits it,
   *  `width` wide, facing a window or door if asked: one undo step. Returns how many were placed. */
  place: (catalogId: string, opts?: { roomId?: string; qty?: number; width?: number; face?: 'window' | 'door' }) => Promise<number>
  /** A new project holding a copy of `data` (an imported file, a share link). */
  addProject: (data: { plan?: HousePlan; design?: Design }) => Promise<string>
  renameProject: (name: string) => Promise<void>
  deleteProject: (id: string) => Promise<void>
  resetStructure: () => void
  setScene: (sceneId: string, patch: Partial<SceneTransform>) => void
  undo: () => void
  redo: () => void
  /** Ends a continuous edit (drag, slider): the next edit starts a new undo step. */
  endGesture: () => void
  /** Runs several edits as one undo step (a room and the walls drawn with it). */
  batch: (fn: () => void) => void
  save: (opts?: SaveOpts) => Promise<void>
  savePlan: (opts?: SaveOpts) => Promise<void>
  teleport: (levelId: string, position: [number, number, number], yaw?: number) => void
  setMeasure: (p: [number, number, number]) => void
  /** an edit from someone else on the same project: applied, not added to the undo history */
  applyRemote: (m: LiveMessage) => void
}

interface SaveOpts { keepalive?: boolean }

enablePatches()
let live: Live | null = null
/** Where local edits are sent; null when nobody else can be listening (browser storage). */
export function attachLive(l: Live | null) { live?.close(); live = l }

let saveTimer: ReturnType<typeof setTimeout> | null = null
let planTimer: ReturnType<typeof setTimeout> | null = null

/** Undo depth. Snapshots share every unchanged branch with their neighbours (immer), so a step
 *  costs the size of what changed, not a copy of the whole project. */
const HISTORY = 100
/** Edits with the same key arriving closer together than this — a drag, a slider, typing in a
 *  field — are one undo step, the way text editors group keystrokes. */
const COALESCE_MS = 800

/** Field-level key for coalescing: dragging an item's position and then recolouring it are two
 *  steps, sixty position updates during one drag are one. */
const keyOf = (scope: string, id: string, patch: object) => `${scope}:${id}:${Object.keys(patch).sort().join(',')}`

type Recipe<T> = (draft: Draft<T>) => void | Draft<T>

export const useStore = create<State>((set, get) => {
  const snapshot = (): Snapshot => ({ design: get().design, plan: get().plan })
  let lastKey: string | null = null
  let lastAt = 0
  let batchDepth = 0
  let batchRecorded = false
  /** The history after an edit, or null when the edit extends the burst already on top of it. */
  const record = (key?: string): Pick<State, 'history' | 'future'> | null => {
    if (batchDepth > 0) {
      if (batchRecorded) return null
      batchRecorded = true
      key = undefined
    }
    const now = performance.now()
    const extend = key !== undefined && key === lastKey && now - lastAt < COALESCE_MS
    lastKey = key ?? null
    lastAt = now
    return extend ? null : { history: [...get().history.slice(-(HISTORY - 1)), snapshot()], future: [] }
  }
  // Immer gives structural sharing: an edit replaces only the objects on the path to what
  // changed, so moving a chair leaves plan, rooms and walls referentially equal and every
  // memo / selector downstream of them stays put. (A deep clone per edit made every edit look
  // like a change to everything.)
  const emit = (target: 'plan' | 'design', patches: Patch[]) => { if (patches.length) live?.send({ type: 'patch', target, patches }) }
  const commit = (mutate: Recipe<Design>, key?: string) => {
    const history = record(key)
    const [design, patches] = produceWithPatches(get().design, mutate)
    set({ design, ...history, dirty: true })
    emit('design', patches)
    scheduleSave()
  }
  /** One history entry covering a plan change and the design change that must go with it, so a
   *  single undo puts everything back. */
  const commitBoth = (mutatePlan: Recipe<HousePlan>, mutateDesign: Recipe<Design>) => {
    const { plan, design } = get()
    if (!plan) return
    const history = record()
    const [nextPlan, planPatches] = produceWithPatches(plan, mutatePlan)
    const [nextDesign, designPatches] = produceWithPatches(design, mutateDesign)
    set({ plan: nextPlan, design: nextDesign, ...history, dirty: true, planDirty: true })
    emit('plan', planPatches); emit('design', designPatches)
    scheduleSave(); schedulePlanSave()
  }
  /** Same, for edits to the building itself (rooms, walls, levels) which live in plan.json. */
  const commitPlan = (mutate: Recipe<HousePlan>, key?: string) => {
    const { plan } = get()
    if (!plan) return
    const history = record(key)
    const [next, patches] = produceWithPatches(plan, mutate)
    set({ plan: next, ...history, planDirty: true })
    emit('plan', patches)
    schedulePlanSave()
  }
  const scheduleSave = () => {
    if (saveTimer) clearTimeout(saveTimer)
    saveTimer = setTimeout(() => { saveTimer = null; void get().save() }, 1500)
  }
  const schedulePlanSave = () => {
    if (planTimer) clearTimeout(planTimer)
    planTimer = setTimeout(() => { planTimer = null; void get().savePlan() }, 1200)
  }
  // Saves run one at a time and each sends the state current when it starts: a slow request can
  // never land after a newer one and overwrite it with older data.
  let designChain: Promise<void> = Promise.resolve()
  let planChain: Promise<void> = Promise.resolve()

  // Closing the tab inside the autosave delay used to drop the last edit (and plan edits have no
  // local backup). Flush on the way out; keepalive lets the request outlive the page.
  if (typeof window !== 'undefined') {
    const flush = () => {
      if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; void get().save({ keepalive: true }) }
      if (planTimer) { clearTimeout(planTimer); planTimer = null; void get().savePlan({ keepalive: true }) }
    }
    window.addEventListener('pagehide', flush)
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flush() })
  }

  return {
    houseId: null, houses: [], plan: null, design: EMPTY, scenes: [], history: [], future: [],
    dirty: false, planDirty: false, saving: false, savedAt: null, error: null,
    // open on the dollhouse view: the whole home at a glance, furniture one click away
    mode: 'design', tool: 'select', levelId: 'etg', selectedId: null, multi: [], hoverRoomId: null,
    panelTab: 'rooms', projectsOpen: false, shortcutsOpen: false, assistantOpen: false, restyleOpen: false, panelOpen: typeof window !== 'undefined' ? window.innerWidth > 900 : true,
    showCeilings: true, showRoof: true, showExterior: true, showModel: true, showSplats: false,
    showPhotosInRooms: true, xray: false, lights: 'auto', sun: 0.45,
    quality: (localStorage.getItem('crib:quality') as Quality | null) ?? 'balanced', exposure: 0.85, autoExposure: true, wallDraft: null,
    backdropId: null, calibrate: { a: null, b: null }, generating: false,
    renderMode: false, renderSamples: 500, renderProgress: 0, renderBusy: false, renderGain: 1, denoise: true, spawn: null, placing: null, demo: new URLSearchParams(typeof location !== 'undefined' ? location.search : '').has('demo'), fly: false,
    measure: { a: null, b: null }, pointerLocked: false, peers: 0,

    init: async () => {
      try {
        await detectBackend()
        // a share link carries a whole project: open it as a copy, then drop it from the address bar
        const shared = sharedIn(location.hash)
        if (shared) {
          history.replaceState(null, '', location.pathname + location.search)
          await decodeShare(shared).then((d) => get().addProject(d)).catch((e: Error) => set({ error: t('Lien de partage illisible : {msg}', { msg: e.message }) }))
          if (get().houseId) return
        }
        const houses = await api.houses()
        set({ houses })
        // a remembered project may have been deleted since: fall back to the first one
        const known = (id: string | null) => (id && houses.some((h) => h.id === id) ? id : null)
        const wanted = known(new URLSearchParams(location.search).get('house')) ?? known(localStorage.getItem('crib:house')) ?? houses[0]?.id
        if (wanted) await get().loadHouse(wanted)
        const m = new URLSearchParams(location.search).get('mode') as Mode | null
        if (m && ['tour', 'design', 'plan', 'capture'].includes(m)) get().setMode(m)
        const lv = new URLSearchParams(location.search).get('level')
        if (lv && get().plan?.levels.some((l) => l.id === lv)) get().setLevel(lv)
        if (new URLSearchParams(location.search).get('model') === '0') set({ showModel: false, showExterior: false, showRoof: false, fly: true })
        const sp = new URLSearchParams(location.search).get('spawn')?.split(',').map(Number)
        if (sp && sp.length >= 3 && sp.every((n) => !Number.isNaN(n))) set({ spawn: { level: get().levelId, position: [sp[0], sp[1], sp[2]], yaw: sp[3] ?? 0 } })
      } catch (e) {
        set({ error: t('Impossible d’ouvrir les projets : {msg}', { msg: (e as Error).message }) })
      }
    },

    loadHouse: async (id) => {
      // plan and design in parallel: two round trips cost one
      const [plan, fetched] = await Promise.all([api.plan(id), api.design(id).catch(() => EMPTY)])
      let design = migrate(fetched)
      const local = localStorage.getItem(`crib:design:${id}`)
      if (local) {
        const ld = JSON.parse(local) as Design
        if ((ld.savedAt ?? 0) > (design.savedAt ?? 0)) design = migrate(ld)
      }
      localStorage.setItem('crib:house', id)
      const top = plan.levels[plan.levels.length - 1]
      design = migrate(design)
      set({
        houseId: id, plan, design, history: [], future: [], dirty: false, planDirty: false,
        levelId: top.id, selectedId: null,
        spawn: startSpot(plan, design, top),
        // a project that carries a reference drawing opens with it visible, ready to trace
        backdropId: plan.drawings?.[plan.drawings.length - 1]?.id ?? null,
        mode: plan.levels.every((l) => !l.rooms.length) ? 'plan' : get().mode,
        tool: plan.levels.every((l) => !l.rooms.length) ? 'room' : get().tool,
      })
      void get().refreshScenes() // splats are optional: do not hold the house back for them
      attachLive(backendKind() === 'server' ? connectLive(id, (m) => get().applyRemote(m)) : null)
      set({ peers: 0 })
    },

    refreshScenes: async () => {
      const id = get().houseId
      if (!id) return
      try { set({ scenes: await api.scenes(id) }) } catch { /* ignore */ }
    },

    setMode: (mode) => {
      const prev = get().mode
      // the panel covers a third of the view: walking needs the whole screen, editing needs the panel
      const wide = typeof window !== 'undefined' && window.innerWidth > 900
      const panelOpen = mode === 'capture' ? true : mode === 'tour' ? false : prev === 'tour' ? wide : get().panelOpen
      const { plan, design, spawn } = get()
      const level = plan?.levels.find((l) => l.id === spawn?.level) ?? plan?.levels[plan.levels.length - 1]
      const restart = mode === 'tour' && plan && level && (!spawn || spawn.auto)
      set({ mode, selectedId: mode === 'tour' ? null : get().selectedId, panelOpen, ...(restart && { spawn: startSpot(plan, design, level) }) })
    },
    setTool: (tool) => {
      set({ tool, measure: { a: null, b: null }, wallDraft: null })
      // rooms and stairs are drawn on the plan
      if ((tool === 'room' || tool === 'stair') && get().mode !== 'plan') get().setMode('plan')
    },
    setLevel: (levelId) => set({ levelId }),
    select: (selectedId) => set({ selectedId, multi: [], panelTab: selectedId ? 'inspector' : get().panelTab }),
    selectMany: (ids) => set({ selectedId: ids.at(-1) ?? null, multi: ids.length > 1 ? ids : [], ...(ids.length && { panelTab: 'inspector' as const }) }),
    toggleSelect: (id) => {
      const cur = selectedItems(get())
      get().selectMany(cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id])
    },
    setHoverRoom: (hoverRoomId) => set({ hoverRoomId }),
    setPanel: (panelTab, open = true) => set({ panelTab, panelOpen: open }),
    togglePanel: () => set({ panelOpen: !get().panelOpen }),
    set: (patch) => set(patch),

    addItem: (catalogId, position, rotationY = 0, snapWalls = true) => {
      lastKey = null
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
      })
      set({ selectedId: id, panelTab: 'inspector' })
      return id
    },
    updateItem: (id, patch) => commit((d) => {
      const it = d.items.find((i) => i.id === id)
      if (it) Object.assign(it, patch)
    }, keyOf('item', id, patch)),
    updateItems: (patches) => {
      const ids = Object.keys(patches)
      if (!ids.length) return
      commit((d) => { for (const it of d.items) if (patches[it.id]) Object.assign(it, patches[it.id]) },
        keyOf('items', ids.sort().join('+'), patches[ids[0]]))
    },
    removeItem: (id) => get().removeItems([id]),
    removeItems: (ids) => {
      const gone = new Set(ids)
      commit((d) => { d.items = d.items.filter((i) => !gone.has(i.id)) })
      if (gone.has(get().selectedId ?? '')) set({ selectedId: null, multi: [] })
    },
    duplicateItem: (id) => get().duplicateItems([id]),
    duplicateItems: (ids) => {
      const src = get().design.items.filter((i) => ids.includes(i.id))
      if (!src.length) return
      const copies = src.map((it) => ({ ...structuredClone(it), id: uid(), position: [it.position[0] + 0.6, it.position[1], it.position[2] + 0.6] as DesignItem['position'] }))
      lastKey = null
      commit((d) => { d.items.push(...copies) })
      get().selectMany(copies.map((c) => c.id))
    },
    copyItems: (ids) => {
      const src = get().design.items.filter((i) => ids.includes(i.id))
      if (src.length) localStorage.setItem('crib:clipboard', JSON.stringify(src))
    },
    pasteItem: () => {
      const { plan, levelId } = get()
      const raw = localStorage.getItem('crib:clipboard')
      const level = plan?.levels.find((l) => l.id === levelId)
      if (!raw || !level) return false
      let src: DesignItem[]
      try { const v = JSON.parse(raw) as DesignItem | DesignItem[]; src = (Array.isArray(v) ? v : [v]).filter((i) => CATALOG[i?.catalog]) } catch { return false }
      if (!src.length) return false
      // same level: beside the originals, like a duplicate; another level: same spot, on its floor
      const copies = src.map((it): DesignItem => ({
        ...it, id: uid(), level: levelId,
        position: it.level === levelId ? [it.position[0] + 0.6, it.position[1], it.position[2] + 0.6] : [it.position[0], level.elevation, it.position[2]],
      }))
      lastKey = null
      commit((d) => { d.items.push(...copies) })
      get().selectMany(copies.map((c) => c.id))
      return true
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
      d.rooms[roomId] = { ...d.rooms[roomId], ...patch }
    }, keyOf('room', roomId, patch)),
    setRooms: (patches) => commit((d) => {
      for (const [id, patch] of Object.entries(patches)) d.rooms[id] = { ...d.rooms[id], ...patch }
    }),
    setScene: (sceneId, patch) => commit((d) => {
      const prev: Partial<SceneTransform> = d.scenes[sceneId] ?? {}
      d.scenes[sceneId] = { position: [0, 0, 0], rotation: [0, 0, 0], scale: 1, visible: true, ...prev, ...patch }
    }, keyOf('scene', sceneId, patch)),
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
    }, keyOf('wall', wallId, patch)),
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
        (d) => { delete d.walls[wallId]; d.addedWalls = d.addedWalls.filter((w) => w.id !== wallId) },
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
    }, `wall-move:${wallId}`),
    editOpening: (openingId, patch) => commitPlan((p) => {
      for (const l of p.levels) {
        const o = l.openings.find((x) => x.id === openingId)
        if (o) Object.assign(o, patch)
      }
    }, keyOf('opening', openingId, patch)),
    removeOpening: (openingId) => {
      commitBoth(
        (p) => { for (const l of p.levels) l.openings = l.openings.filter((o) => o.id !== openingId) },
        (d) => { delete d.openings[openingId]; d.addedOpenings = d.addedOpenings.filter((o) => o.id !== openingId) },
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
        l.rooms.push({ id, name: name ?? t('Pièce {n}', { n: l.rooms.length + 1 }), type: 'living', polygon, floor: 'parquet', wallColor: '#efeae2', ceiling: true })
      })
      set({ selectedId: `room:${id}`, panelTab: 'inspector' })
      return id
    },
    updateRoomPlan: (roomId, patch) => commitPlan((p) => {
      for (const l of p.levels) {
        const r = l.rooms.find((x) => x.id === roomId)
        if (r) Object.assign(r, patch)
      }
    }, keyOf('room-plan', roomId, patch)),
    removeRoom: (roomId) => {
      commitPlan((p) => { for (const l of p.levels) l.rooms = l.rooms.filter((r) => r.id !== roomId) })
      if (get().selectedId === `room:${roomId}`) set({ selectedId: null })
    },
    addLevel: () => {
      const id = `lvl_${uid()}`
      commitPlan((p) => {
        const top = p.levels[p.levels.length - 1]
        p.levels.push({
          id, name: t('Niveau {n}', { n: p.levels.length + 1 }),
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
    }, keyOf('level', levelId, patch)),
    addStair: (a, b) => {
      const { plan, levelId } = get()
      const i = plan?.levels.findIndex((l) => l.id === levelId) ?? -1
      if (!plan || i < 0) return null
      const level = plan.levels[i]
      const s = drawStair(a, b, level)
      if (!s) return null
      commitPlan((p) => {
        ;(p.levels[i].stairs ??= []).push(s)
        // the floor above gets the hole the flight climbs through
        if (p.levels[i + 1]) (p.levels[i + 1].floorHoles ??= []).push(stairwell(s, level))
      })
      set({ selectedId: `stair:${s.id}`, multi: [], panelTab: 'inspector' })
      return s.id
    },
    removeStair: (id) => {
      const plan = get().plan
      const i = plan?.levels.findIndex((l) => l.stairs?.some((s) => s.id === id)) ?? -1
      if (!plan || i < 0) return
      const s = plan.levels[i].stairs!.find((x) => x.id === id)!
      const hole = JSON.stringify(stairwell(s, plan.levels[i]))
      commitPlan((p) => {
        p.levels[i].stairs = p.levels[i].stairs!.filter((x) => x.id !== id)
        const above = p.levels[i + 1]
        if (above?.floorHoles) above.floorHoles = above.floorHoles.filter((h) => JSON.stringify(h) !== hole)
      })
      if (get().selectedId === `stair:${id}`) set({ selectedId: null })
    },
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
      const { hidden: _hidden, ...tf } = patch
      d.transform = { ...t, ...tf }
    }, keyOf('drawing', id, patch)),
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
      if (!houseId || !plan || !d?.transform) return t('calibrez d’abord le plan de référence')
      set({ generating: true })
      try {
        const [r, { guessRoomTypes }] = await Promise.all([
          api.vectorize(houseId, { drawing: d.id, metresPerPx: d.transform.scale, origin: [d.transform.x, d.transform.y] }),
          import('../lib/roomtype'),
        ])
        const walls = r.walls as Level['walls'], openings = r.openings as Level['openings']
        // the reader sees outlines, not uses: tell the kitchen from the bedrooms by size, windows,
        // doors and neighbours, then name the rooms in the interface's language
        const read = { ...plan.levels.find((x) => x.id === levelId)!, walls, openings, rooms: r.rooms as Level['rooms'] }
        const guess = guessRoomTypes(read, { exteriorWallIds: new Set(walls.filter((w) => w.exterior).map((w) => w.id)) })
        const rooms = nameRooms(read.rooms.map((room) => ({ ...room, type: guess[room.id]?.type ?? room.type })))
        commitPlan((p) => {
          const l = p.levels.find((x) => x.id === levelId)
          if (!l) return
          Object.assign(l, { walls, openings, rooms })
        })
        set({ selectedId: null })
        return walls.length ? t('{w} murs, {r} pièces, {o} ouvertures trouvés.', { w: walls.length, r: rooms.length, o: openings.length })
          : t('Aucun mur trouvé : vérifiez l’échelle, ou le plan est peut-être trop pâle.')
      } catch (e) {
        set({ error: (e as Error).message })
        return (e as Error).message
      } finally {
        set({ generating: false })
      }
    },
    // ---- projects --------------------------------------------------------------------------
    createProject: async (name, copyFrom) => {
      const r = await api.createHouse({ name, copyFrom, levelName: t('Rez-de-chaussée') })
      set({ houses: await api.houses() })
      await get().loadHouse(r.id)
      return r.id
    },
    createSample: async () => {
      const name = t('Maison exemple')
      const [{ samplePlan, sampleDesign }, r] = await Promise.all([import('../lib/sample'), api.createHouse({ name, levelName: t('Rez-de-chaussée') })])
      await api.savePlan(r.id, samplePlan(r.id, name))
      await api.saveDesign(r.id, { ...sampleDesign(), savedAt: Date.now() / 1000 })
      set({ houses: await api.houses() })
      await get().loadHouse(r.id)
      return r.id
    },
    importProject: async (file) => {
      const data = JSON.parse(await file.text()) as unknown
      const rp = await import('../lib/roomplan')
      if (!rp.isRoomPlan(data)) return get().addProject(data as { plan?: HousePlan; design?: Design })
      // a scan: one level holding what the phone saw, its furniture placed from the catalogue
      const scan = rp.parseRoomPlan(data, { levelId: 'rdc' })
      if (!scan.walls.length) throw new Error(scan.notes[0] ?? t('ce scan ne contient aucun mur'))
      const plan = blankPlan('scan', t('Scan importé'), t('Rez-de-chaussée'))
      Object.assign(plan.levels[0], { walls: scan.walls, openings: scan.openings, rooms: nameRooms(scan.rooms) })
      const xs = scan.walls.flatMap((w) => [w.from[0], w.to[0]]), zs = scan.walls.flatMap((w) => [w.from[1], w.to[1]])
      plan.footprint = { width: Math.ceil(Math.max(...xs) + 0.5), depth: Math.ceil(Math.max(...zs) + 0.5) }
      const items = scan.items.map((i): DesignItem => ({ ...i, id: uid(), level: plan.levels[0].id }))
      return get().addProject({ plan, design: { ...EMPTY, items } })
    },
    importModel: async (file) => {
      const houseId = get().houseId
      if (!houseId) throw new Error('no project open')
      const { measure } = await import('../lib/models')
      const size = await measure(await file.arrayBuffer())
      const { file: rel } = await api.uploadModel(houseId, file)
      const id = uid()
      commit((d) => { (d.models ??= {})[id] = { name: file.name.replace(/\.glb$/i, ''), file: rel, size } })
      set({ placing: `model:${id}` })
      return `model:${id}`
    },
    removeModel: (id) => commit((d) => {
      if (d.models) delete d.models[id]
      d.items = d.items.filter((i) => i.catalog !== `model:${id}`)
    }),
    furnish: async (roomId) => {
      const { furnishLevel, furnishRoom } = await import('../lib/layout')
      const { plan, design, levelId } = get()
      const level = plan?.levels.find((l) => l.id === levelId)
      const room = level?.rooms.find((r) => r.id === roomId)
      if (!plan || !level || (roomId && !room)) return { added: 0, skipped: [] }
      const eff = effectiveLevel(plan, design, levelId) // with the walls and openings the user changed
      const lv = { ...level, walls: eff.walls, openings: eff.openings }
      // one room asked for by name is furnished around what it already holds; the whole level only
      // where nothing stands yet
      const r = room ? furnishRoom(room, lv, design.items.filter((i) => i.level === levelId)) : furnishLevel(lv, design.items)
      const added = r.items.map((i): DesignItem => ({ ...i, id: uid(), level: levelId }))
      if (added.length) {
        lastKey = null
        commit((d) => { d.items.push(...added) })
      }
      return { added: added.length, skipped: Array.isArray(r.skipped) ? r.skipped : Object.values(r.skipped).flat() }
    },
    place: async (catalogId, opts = {}) => {
      const { placeOne } = await import('../lib/layout')
      const { plan, design, levelId } = get()
      const level = plan?.levels.find((l) => l.id === levelId), e = CATALOG[catalogId]
      if (!plan || !level || !e) return 0
      const want = ROOM_FOR[e.category], area = (r: Room) => Math.abs(polyArea(r.polygon))
      const room = level.rooms.find((r) => r.id === opts.roomId)
        ?? [...level.rooms].filter((r) => r.type !== 'outdoor' || want === 'outdoor').sort((a, b) => Number(b.type === want) - Number(a.type === want) || area(b) - area(a))[0]
      if (!room) return 0
      const eff = effectiveLevel(plan, design, levelId), lv = { ...level, walls: eff.walls, openings: eff.openings }
      const scale: [number, number, number] = [opts.width ? Math.round((opts.width / e.size[0]) * 1000) / 1000 : 1, 1, 1]
      const added: DesignItem[] = [], here = design.items.filter((i) => i.level === levelId)
      for (let k = 0; k < Math.min(opts.qty ?? 1, 12); k++) {
        const it = placeOne(room, lv, [...here, ...added], catalogId, { scale, face: opts.face })
        if (!it) break
        added.push({ ...it, id: uid(), level: levelId })
      }
      if (added.length) {
        lastKey = null
        commit((d) => { d.items.push(...added) })
        get().selectMany(added.map((a) => a.id))
      }
      return added.length
    },
    addProject: async (data) => {
      if (!data.plan?.levels?.length) throw new Error(t('ce fichier n’est pas un projet Crib'))
      const r = await api.createHouse({ name: data.plan.name || t('Projet importé') })
      // the drawings' image files are not in the .json: keep the building, drop dangling references
      await api.savePlan(r.id, { ...data.plan, id: r.id, name: r.name, drawings: [] })
      if (data.design) await api.saveDesign(r.id, { ...migrate(data.design), savedAt: Date.now() / 1000 })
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
    resetStructure: () => commit((d) => { d.walls = {}; d.addedWalls = []; d.openings = {}; d.addedOpenings = [] }),
    undo: () => {
      const { history, future, plan, design } = get()
      if (!history.length) return
      const prev = history[history.length - 1]
      lastKey = null
      // only what the step actually touched is marked for saving
      const designChanged = prev.design !== design, planChanged = prev.plan !== plan
      set({ ...prev, history: history.slice(0, -1), future: [snapshot(), ...future], dirty: get().dirty || designChanged, planDirty: get().planDirty || planChanged })
      if (designChanged) scheduleSave()
      if (planChanged) schedulePlanSave()
      if (designChanged || planChanged) live?.send({ type: 'state', ...(planChanged && prev.plan && { plan: prev.plan }), ...(designChanged && { design: prev.design }) })
    },
    redo: () => {
      const { history, future, plan, design } = get()
      if (!future.length) return
      const next = future[0]
      lastKey = null
      const designChanged = next.design !== design, planChanged = next.plan !== plan
      set({ ...next, future: future.slice(1), history: [...history, snapshot()], dirty: get().dirty || designChanged, planDirty: get().planDirty || planChanged })
      if (designChanged) scheduleSave()
      if (planChanged) schedulePlanSave()
      if (designChanged || planChanged) live?.send({ type: 'state', ...(planChanged && next.plan && { plan: next.plan }), ...(designChanged && { design: next.design }) })
    },
    endGesture: () => { lastKey = null },
    batch: (fn) => {
      if (batchDepth++ === 0) { batchRecorded = false; lastKey = null }
      try { fn() } finally { if (--batchDepth === 0) lastKey = null }
    },
    savePlan: (opts = {}) => (planChain = planChain.then(async () => {
      const { houseId, plan } = get()
      if (!houseId || !plan) return
      try {
        await api.savePlan(houseId, plan, opts)
        // an edit made while the request was in flight is still unsaved
        if (get().plan === plan) set({ planDirty: false, error: null })
      } catch (e) {
        set({ error: t('Plan non enregistré : {msg}', { msg: (e as Error).message }) })
      }
    })),
    save: (opts = {}) => (designChain = designChain.then(async () => {
      const { houseId, design } = get()
      if (!houseId) return
      const stamped = { ...design, savedAt: Date.now() / 1000 }
      localStorage.setItem(`crib:design:${houseId}`, JSON.stringify(stamped))
      set({ saving: true })
      try {
        await api.saveDesign(houseId, stamped, opts)
        set({ savedAt: stamped.savedAt, error: null, ...(get().design === design && { dirty: false }) })
      } catch (e) {
        set({ error: t('Aménagement non enregistré : {msg}', { msg: (e as Error).message }) })
      } finally {
        set({ saving: false })
      }
    })),
    teleport: (levelId, position, yaw = 0) => {
      const [x, z] = freeSpot(get().design, levelId, [position[0], position[2]])
      set({ levelId, spawn: { level: levelId, position: [x, position[1], z], yaw }, mode: 'tour' })
    },
    applyRemote: (m) => {
      const { plan, design, dirty, planDirty } = get()
      if (m.type === 'peers') { set({ peers: Math.max(0, m.count - 1) }); return }
      if (m.type === 'hello') { if (plan) live?.send({ type: 'state', plan, design }); return }
      // someone else's edit: what they did is theirs to save, so this does not mark anything dirty
      try {
        if (m.type === 'patch' && m.target === 'design') set({ design: applyPatches(design, m.patches) })
        if (m.type === 'patch' && m.target === 'plan' && plan) set({ plan: applyPatches(plan, m.patches) })
        // a whole document replaces ours only if ours has nothing unsaved to lose
        if (m.type === 'state') set({ ...(m.plan && !planDirty && { plan: m.plan }), ...(m.design && !dirty && { design: migrate(m.design) }) })
      } catch { /* a patch for something we no longer have: the next save or state message settles it */ }
    },
    setMeasure: (p) => {
      const m = get().measure
      if (!m.a || (m.a && m.b)) set({ measure: { a: p, b: null } })
      else set({ measure: { a: m.a, b: p } })
    },
  }
})

// imported models live in the design but are looked up in the catalogue: keep the two in step,
// whatever changed the design (opening a project, undo, a peer's edit)
useStore.subscribe((s, prev) => { if (s.design.models !== prev.design.models) syncModels(s.design.models) })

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

/** Where a visitor starts on a level: the hall, else the living room, else the biggest room; at
 *  one end of it, looking along its length, so the first view is the room and not a wall. */
export function startSpot(plan: HousePlan, design: Design, level: Level): Spawn {
  const area = (r: Room) => {
    let a = 0
    for (let i = 0, j = r.polygon.length - 1; i < r.polygon.length; j = i++) a += (r.polygon[j][0] + r.polygon[i][0]) * (r.polygon[j][1] - r.polygon[i][1])
    return Math.abs(a / 2)
  }
  // the biggest of each: a traced plan types every room as a living room
  const biggest = (rooms: Room[]) => rooms.reduce<Room | undefined>((best, r) => (!best || area(r) > area(best) ? r : best), undefined)
  const room = biggest(level.rooms.filter((r) => /hall/i.test(r.name))) ?? biggest(level.rooms.filter((r) => r.type === 'living')) ?? biggest(level.rooms)
  // a brand-new project has no rooms yet: stand in the middle of the site
  let at: [number, number] = [plan.footprint.width / 2, plan.footprint.depth / 2], yaw = 0
  if (room) {
    const c = centroid(room.polygon)
    const xs = room.polygon.map((p) => p[0]), zs = room.polygon.map((p) => p[1])
    const w = Math.max(...xs) - Math.min(...xs), d = Math.max(...zs) - Math.min(...zs)
    // step back a quarter of the length and face the far end (yaw 0 looks towards -z)
    const back: [number, number] = w >= d ? [c[0] - w / 4, c[1]] : [c[0], c[1] + d / 4]
    at = pointInPoly(back, room.polygon) ? back : c
    yaw = w >= d ? -Math.PI / 2 : 0
  }
  const [x, z] = freeSpot(design, level.id, at)
  return { level: level.id, position: [x, level.elevation + 1.62, z], yaw, auto: true }
}

export function centroid(poly: [number, number][]): [number, number] {
  let x = 0, y = 0
  for (const p of poly) { x += p[0]; y += p[1] }
  return [x / poly.length, y / poly.length]
}

export { pointInPoly }

/** A handle on the live 3D view, for exporters, screenshots, the AI restyle and headless tests. It
 *  sits in the first-load chunk so that the lazy chunks using it share it without one more chunk. */
export const sceneRef: {
  scene: THREE.Scene | null; camera: THREE.Camera | null; gl: THREE.WebGLRenderer | null
  capture: ((type: string, quality?: number) => string) | null
} = { scene: null, camera: null, gl: null, capture: null }

/** The furniture selected right now, whichever way it was picked. */
export function selectedItems(s: Pick<State, 'selectedId' | 'multi' | 'design'>): string[] {
  const ids = s.selectedId && s.multi.includes(s.selectedId) ? s.multi : s.selectedId ? [s.selectedId] : []
  return ids.filter((id) => s.design.items.some((i) => i.id === id))
}

const NO_ISSUES = new Map<string, Issue[]>()
let issueMemo: { plan: HousePlan; design: Design; levelId: string; out: Map<string, Issue[]> } | null = null
/** What is wrong with where the furniture of the current level stands, by item. Worked out once
 *  per edit, however many components ask. */
export function issuesOf(s: Pick<State, 'plan' | 'design' | 'levelId'>): Map<string, Issue[]> {
  // the same object for the same state, always: React re-renders forever on a fresh one
  if (!s.plan) return NO_ISSUES
  if (issueMemo && issueMemo.plan === s.plan && issueMemo.design === s.design && issueMemo.levelId === s.levelId) return issueMemo.out
  const out = new Map<string, Issue[]>()
  for (const i of checkLevel(s.plan, s.design, s.levelId)) out.set(i.item, [...(out.get(i.item) ?? []), i])
  issueMemo = { plan: s.plan, design: s.design, levelId: s.levelId, out }
  return out
}

/** effective walls + openings of a level after structural edits. Stable across edits that do not
 *  touch the structure (effectiveLevel is memoised on the parts it reads). */
export function useLevelStructure(levelId: string) {
  return useStore((s) => (s.plan ? effectiveLevel(s.plan, s.design, levelId) : null))
}

/**
 * Subscribe to a few fields of the store. A bare `useStore()` re-renders the component on *every*
 * change anywhere — each path-tracer progress tick, each frame of a drag, each step of the
 * auto-exposure — so components pick exactly what they read, compared shallowly.
 */
export function useStorePick<K extends keyof State>(...keys: K[]): Pick<State, K> {
  return useStore(useShallow((s: State) => {
    const out = {} as Pick<State, K>
    for (const k of keys) out[k] = s[k]
    return out
  }))
}
