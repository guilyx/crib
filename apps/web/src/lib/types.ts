// ---- Floor plan (data/houses/<id>/plan.json) --------------------------------------------
// Plan coordinates are metres: x west→east, y back→front. Height z, 0 = ground-floor slab.
// In three.js: X = plan x, Z = plan y, Y = height.
export type Vec2 = [number, number]

export type RoomType =
  | 'bedroom' | 'bathroom' | 'wc' | 'kitchen' | 'living' | 'corridor' | 'stairs'
  | 'storage' | 'laundry' | 'garage' | 'outdoor'

export type FloorMaterialId =
  | 'parquet' | 'laminate' | 'tile' | 'tile_dark' | 'tile_pattern' | 'concrete' | 'carpet' | 'stone'

export interface Room {
  id: string
  name: string
  type: RoomType
  polygon: Vec2[]
  floor: FloorMaterialId
  wallColor: string
  ceiling: boolean
}

export interface Wall {
  id: string
  from: Vec2
  to: Vec2
  thickness: number
  exterior: boolean
  height?: number
}

export type OpeningType = 'door' | 'window' | 'garage' | 'french' | 'glassblock' | 'hatch'

export interface Opening {
  id: string
  wall: string
  type: OpeningType
  offset: number // along wall from `from`, to opening centre
  width: number
  height: number
  sill: number
  exterior?: boolean
  arched?: boolean
  glazed?: boolean
}

export interface Stair {
  id: string
  from: Vec2 // centre of the first riser
  dir: Vec2 // unit direction of travel (going up)
  width: number
  steps: number
  rise: number
  run: number
  z0: number
  descending?: boolean
}

export interface Level {
  id: string
  name: string
  elevation: number
  height: number
  slab: number
  rooms: Room[]
  walls: Wall[]
  openings: Opening[]
  stairs?: Stair[]
  floorHoles?: Vec2[][]
}

export interface HousePlan {
  id: string
  name: string
  units: 'm'
  footprint: { width: number; depth: number }
  site: { groundZ: number; drivewayZ: number; driveway: Vec2[]; lot: Vec2[] }
  levels: Level[]
  roof: { type: 'gable'; ridgeAxis: 'x' | 'y'; pitch: number; eave: number; overhang: number; chimneys?: Vec2[] }
  photos: Record<string, string[]>
  /** reference floor plans shown under the 2D editor; `transform` places them in plan metres */
  drawings: {
    id: string; name: string; file: string
    transform?: { x: number; y: number; scale: number; rotation: number; opacity: number }
    hidden?: boolean
  }[]
}

// ---- Design state (data/houses/<id>/design.json) ---------------------------------------
export interface DesignItem {
  id: string
  catalog: string // catalog entry id
  level: string
  name?: string
  position: [number, number, number] // three.js world coords (x, y-up, z)
  rotationY: number
  scale: [number, number, number]
  color?: string
  glb?: string // url of an imported model (optional)
  /** what this piece costs, in euros, when the user knows better than the catalogue estimate */
  price?: number
  /** where to buy it */
  link?: string
  /** a lamp's bulb: its colour, its strength (1 = as sold), and whether it ignores the day (true = always on, false = off) */
  light?: Bulb
  /** stays where it is: a click goes through it */
  locked?: boolean
  /** kept in the project and the budget, not drawn and not checked */
  hidden?: boolean
}

/** Structural edits live in the design layer: the plan stays the surveyed truth, the design says
 *  what you knocked through, thickened or added on top of it. */
export interface WallEdit { removed?: boolean; thickness?: number; height?: number }
export interface OpeningEdit { removed?: boolean; width?: number; height?: number; sill?: number; offset?: number; type?: OpeningType }
export interface AddedWall extends Wall { level: string }
export interface AddedOpening extends Opening { level: string }

export interface Bulb { color?: string; power?: number; on?: boolean }

export interface RoomOverride {
  /** the ceiling fitting's bulb; power 0 takes the fitting away */
  light?: Bulb
  floor?: FloorMaterialId
  wallColor?: string
  ceiling?: boolean
  name?: string
}

export interface SceneTransform {
  position: [number, number, number]
  rotation: [number, number, number] // euler XYZ radians
  scale: number
  visible?: boolean
}

export interface Design {
  version: number
  items: DesignItem[]
  rooms: Record<string, RoomOverride>
  scenes: Record<string, SceneTransform>
  walls: Record<string, WallEdit>
  addedWalls: AddedWall[]
  openings: Record<string, OpeningEdit>
  addedOpenings: AddedOpening[]
  /** furniture models brought in by the user (.glb), by id; items use them as catalog `model:<id>` */
  models?: Record<string, ModelEntry>
  /** which way the home faces and how far north it stands: where the sun is */
  site?: { north: number; latitude: number }
  savedAt?: number
}

export interface ModelEntry {
  name: string
  /** project-relative path of the .glb */
  file: string
  /** width, height, depth in metres, measured when imported */
  size: [number, number, number]
}

// ---- API shapes ------------------------------------------------------------------------
export interface SceneMeta {
  id: string
  name?: string
  file?: string
  url?: string
  gaussians?: number
  shDegree?: number
  status?: { state: string; stage?: string; progress?: number; message?: string; error?: string }
  upright?: { quaternion: [number, number, number, number]; center: [number, number, number]; extent: number }
  transform?: SceneTransform
  stats?: Record<string, unknown>
}

export interface Job {
  id: string
  house: string
  scene: string
  status: 'running' | 'done' | 'failed' | 'cancelled'
  started: number
  error?: string
  progress?: { stage?: string; progress?: number; message?: string; state?: string }
  tail?: string[]
}

export interface MediaBatch { batch: string; count: number; files: string[] }
