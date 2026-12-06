// Apple RoomPlan importer. An iPhone or iPad with LiDAR scans a room with RoomPlan (iOS 16+) and apps
// save the result with Swift's JSONEncoder: a CapturedRoom (one scan) or, from iOS 17, a
// CapturedStructure (several scans merged, each kept under `rooms`). This turns either into crib
// walls, openings, rooms and catalog furniture.
//
// What the files hold, checked against Apple's docs and real exports:
// - walls/doors/windows/openings/floors are flat rectangles: `dimensions` = [width, height, depth] with
//   depth 0 (a CapturedStructure puts its estimate of a shared wall's thickness there), `transform` =
//   16 floats, a column-major 4×4 matrix in metres whose last column is the centre. Local +x runs
//   along the surface, +y is up and +z faces into the room.
// - objects are boxes with the same two fields; their front is local +z.
// - `category` is a Swift enum: {"wall":{}}, {"door":{"isOpen":false}}, {"sofa":{}}… Doors and windows
//   name their wall in `parentIdentifier` (iOS 17+), floors outline the room in `polygonCorners` (in
//   their own plane), and a curved wall has a `curve` but its width is still the straight chord.
// - The world is ARKit's: right-handed, y up, origin wherever the phone started. three.js is
//   right-handed and y-up too, so RoomPlan (x, z) is crib plan (x, y) as it is, with no mirroring.
import { CATALOG } from './catalog'
import { pointInPoly, polyArea } from './geometry'
import type { DesignItem, Opening, OpeningType, Room, RoomType, Vec2, Wall } from './types'

export interface RoomPlanOptions {
  levelId?: string // prefix for the ids of the new walls, openings and rooms
  elevation?: number // floor height of the target level: items stand on it
  story?: number // storey to take from a multi-storey scan (default: the lowest)
  align?: boolean // turn the scan so its walls run along the plan axes (default true)
}
export interface RoomPlanImport {
  walls: Wall[]
  openings: Opening[]
  rooms: Room[]
  items: Omit<DesignItem, 'id' | 'level'>[]
  notes: string[]
}

type Obj = Record<string, unknown>
type V3 = [number, number, number]
interface El { id: string; parent: string; cat: string; attrs: Obj; m: number[]; d: V3; story: number; curved: boolean; corners: V3[] }

const KINDS = ['walls', 'doors', 'windows', 'openings', 'objects', 'floors'] as const
type Kind = (typeof KINDS)[number]
const CAT: Record<Kind, string> = { walls: 'wall', doors: 'door', windows: 'window', openings: 'opening', objects: '', floors: 'floor' }
const THICKNESS = 0.12 // RoomPlan walls are planes with no thickness; a typical partition
const SNAP = 0.1 // wall ends this close are the same corner
const NEAR = 0.25 // a door or window with no parent belongs to a parallel wall this close

const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v)
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const round = (v: number, per = 1000) => Math.round(v * per) / per
const dist = (p: Vec2, q: Vec2) => Math.hypot(p[0] - q[0], p[1] - q[1])
const cross = (p: Vec2, q: Vec2) => p[0] * q[1] - p[1] * q[0]
const minOf = (v: number[]) => (v.length ? Math.min(...v) : undefined)
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`
const tag = (v: unknown) => (typeof v === 'string' ? v : isObj(v) ? (Object.keys(v)[0] ?? '') : '')

/** 16 floats, column-major. Also takes [[c0], [c1], [c2], [c3]], and rows from hand-rolled exporters. */
function mat(v: unknown): number[] | null {
  const a: unknown = Array.isArray(v) && v.length === 4 && v.every(Array.isArray) ? v.flat() : v
  if (!Array.isArray(a) || a.length !== 16 || !a.every(isNum)) return null
  const m = a as number[]
  const rows = Math.abs(m[12]) + Math.abs(m[13]) + Math.abs(m[14]) < 1e-9 && Math.abs(m[3]) + Math.abs(m[7]) + Math.abs(m[11]) > 1e-9
  return rows ? m.map((_, i) => m[(i % 4) * 4 + Math.floor(i / 4)]) : m
}

function vec3(v: unknown): V3 | null {
  const a = isObj(v) ? [v.x, v.y, v.z] : v
  return Array.isArray(a) && isNum(a[0]) && isNum(a[1]) && isNum(a[2]) ? [a[0], a[1], a[2]] : null
}

function read(o: Obj, kind: Kind, bad: { n: number }): El[] {
  return arr(o[kind]).flatMap((e, i): El[] => {
    const m = isObj(e) ? mat(e.transform) : null
    const d = isObj(e) ? vec3(e.dimensions) : null
    if (!isObj(e) || !m || !d) { bad.n++; return [] }
    return [{
      id: typeof e.identifier === 'string' ? e.identifier : `${kind}#${i}`,
      parent: typeof e.parentIdentifier === 'string' ? e.parentIdentifier : '',
      cat: tag(e.category) || CAT[kind],
      attrs: isObj(e.attributes) ? e.attributes : {},
      m, d,
      story: isNum(e.story) ? e.story : 0,
      curved: isObj(e.curve),
      corners: arr(e.polygonCorners).map(vec3).filter((c) => c !== null),
    }]
  })
}

const hasSurfaces = (o: unknown): o is Obj =>
  isObj(o) && KINDS.some((k) => arr(o[k]).some((e) => isObj(e) && !!mat(e.transform) && !!vec3(e.dimensions)))
const isScan = (o: unknown): o is Obj => hasSurfaces(o) || (isObj(o) && arr(o.rooms).some(hasSurfaces))

/** The CapturedRoom or CapturedStructure in `json`, also looking one level into the envelopes apps
 *  wrap it in ({ "structure": … }, { "rooms": [scan, …] }) and taking raw JSON text. */
function unwrap(json: unknown): Obj | null {
  let j = json
  if (typeof j === 'string') { try { j = JSON.parse(j) } catch { return null } }
  if (Array.isArray(j)) j = { rooms: j }
  if (!isObj(j)) return null
  if (hasSurfaces(j)) return j
  // an envelope may hold both the merged structure and its scans: the merged one is better
  const inner = Object.values(j).map((v) => (Array.isArray(v) ? { rooms: v } : v))
  return inner.find(hasSurfaces) ?? [j, ...inner].find(isScan) ?? null
}

/** Whether a dropped .json file looks like RoomPlan output. */
export function isRoomPlan(json: unknown): boolean {
  return unwrap(json) !== null
}

export function parseRoomPlan(json: unknown, opts: RoomPlanOptions = {}): RoomPlanImport {
  const out: RoomPlanImport = { walls: [], openings: [], rooms: [], items: [], notes: [] }
  try {
    const src = unwrap(json)
    if (src) build(src, opts, out)
    else out.notes.push('Not a RoomPlan scan: expected the JSON of a CapturedRoom or CapturedStructure.')
    return out
  } catch (e) {
    // the file comes from the user: anything the checks above missed must not take the app down
    return { walls: [], openings: [], rooms: [], items: [], notes: [`Could not read the scan: ${e instanceof Error ? e.message : String(e)}`] }
  }
}

function build(src: Obj, opts: RoomPlanOptions, out: RoomPlanImport) {
  const pre = opts.levelId ?? 'rp'
  const bad = { n: 0 }
  // A CapturedStructure keeps each scan under `rooms` and the merged result (shared walls joined once,
  // floors levelled) at the top: geometry comes from the merged arrays, outlines and names per scan.
  const scans = arr(src.rooms).filter(hasSurfaces)
  const geo = hasSurfaces(src) || !scans.length ? [src] : scans
  const all = Object.fromEntries(KINDS.map((k) => [k, geo.flatMap((o) => read(o, k, bad))])) as Record<Kind, El[]>

  const pool = all.walls.length ? all.walls : KINDS.flatMap((k) => all[k])
  const story = opts.story ?? minOf(pool.map((e) => e.story)) ?? 0
  const here = (e: El) => e.story === story
  const total = KINDS.reduce((n, k) => n + all[k].length, 0)
  for (const k of KINDS) all[k] = all[k].filter(here)
  const elsewhere = total - KINDS.reduce((n, k) => n + all[k].length, 0)

  // The AR session's axes point wherever the phone did when the scan started. Turn the scan so the
  // longest run of parallel or square walls (directions compared modulo 90°) lies along the plan
  // axes; an average would leave every wall a little off in a room with a slanted one.
  const fold = (a: number) => a - Math.round(a / (Math.PI / 2)) * (Math.PI / 2)
  const dirs = all.walls.map((w) => ({ a: fold(Math.atan2(w.m[2], w.m[0])), l: w.d[0] }))
  let phi = 0, most = 0
  for (const d of opts.align === false ? [] : dirs) {
    const agree = dirs.filter((e) => Math.abs(fold(e.a - d.a)) < 0.05) // within 3°
    const len = agree.reduce((s, e) => s + e.l, 0)
    if (len > most) { most = len; phi = d.a + agree.reduce((s, e) => s + e.l * fold(e.a - d.a), 0) / len }
  }
  const cs = Math.cos(phi), sn = Math.sin(phi)
  const turn = (x: number, z: number): Vec2 => [cs * x + sn * z, -sn * x + cs * z] // a three.js yaw of phi
  const turned = (e: El): El => {
    const m = e.m.slice()
    for (const i of [0, 4, 8, 12]) [m[i], m[i + 2]] = turn(e.m[i], e.m[i + 2])
    return { ...e, m }
  }
  for (const k of KINDS) all[k] = all[k].map(turned)

  const floorY = minOf(all.walls.map((w) => w.m[13] - w.d[1] / 2)) ?? minOf(all.floors.map((f) => f.m[13]))
    ?? minOf(all.objects.map((o) => o.m[13] - o.d[1] / 2)) ?? 0

  // ---- walls
  let curved = 0
  const segs: { el: El; a: Vec2; b: Vec2; u: Vec2; n: Vec2; t: number; shift: number }[] = []
  const wallOf = new Map<string, number>()
  for (const el of all.walls) {
    const [a, b] = ends(el), d = el.d
    if (d[0] < 0.05) { bad.n++; continue }
    // the same wall listed by two scans (a structure given as its rooms only) is one thin wall between them
    const same = segs.findIndex((s) => Math.max(dist(s.a, a), dist(s.b, b)) <= SNAP || Math.max(dist(s.a, b), dist(s.b, a)) <= SNAP)
    if (same >= 0) { segs[same].shift = 0; wallOf.set(el.id, same); continue }
    if (el.curved) curved++
    const u: Vec2 = [(b[0] - a[0]) / d[0], (b[1] - a[1]) / d[0]]
    const n: Vec2 = cross(u, [el.m[8], el.m[10]]) >= 0 ? [-u[1], u[0]] : [u[1], -u[0]] // towards the room
    const t = d[2] > 0.02 ? d[2] : THICKNESS
    wallOf.set(el.id, segs.length)
    // A plane is the room-side face of its wall: move the centre line out so that face stays where it
    // was scanned. A scanned thickness (shared walls of a structure) comes with the plane in the middle.
    segs.push({ el, a, b, u, n, t, shift: d[2] > 0.02 ? 0 : t / 2 })
  }
  // ends that nearly touch become one corner
  const groups: Vec2[][] = []
  for (const p of segs.flatMap((s) => [s.a, s.b])) {
    const g = groups.find((g) => dist(g[0], p) <= SNAP)
    if (g) g.push(p)
    else groups.push([p])
  }
  for (const g of groups) {
    const x = g.reduce((s, p) => s + p[0], 0) / g.length, y = g.reduce((s, p) => s + p[1], 0) / g.length
    for (const p of g) { p[0] = x; p[1] = y }
  }
  // Moved apart, the centre lines no longer meet: end each wall where its centre line crosses that of
  // the wall it runs into (a corner or a T), whichever crossing is nearest.
  const moved = (s: (typeof segs)[number], p: Vec2): Vec2 => [p[0] - s.n[0] * s.shift, p[1] - s.n[1] * s.shift]
  out.walls = segs.map((s, i) => {
    const [from, to] = [s.a, s.b].map((e) => {
      let best = moved(s, e), bd = 0.5
      for (const o of segs) {
        if (o === s || segDist(e, o.a, o.b) > SNAP) continue
        const x = meet(moved(s, e), s.u, moved(o, o.a), o.u)
        if (x && dist(x, e) < bd) { best = x; bd = dist(x, e) }
      }
      return best
    })
    return { id: `${pre}_w${i + 1}`, from, to, thickness: round(s.t), exterior: false, height: round(s.el.d[1], 100) }
  })

  // ---- doors, windows and openings (doorless passages)
  const counts = { door: 0, window: 0, opening: 0 }
  let orphans = 0
  for (const el of [...all.doors, ...all.windows, ...all.openings]) {
    const c: Vec2 = [el.m[12], el.m[14]]
    let wi = wallOf.get(el.parent) ?? -1
    if (wi < 0) {
      // before iOS 17 nothing names the wall: take the nearest one running the same way
      const [p, q] = ends(el), len = dist(p, q) || 1, ou: Vec2 = [(q[0] - p[0]) / len, (q[1] - p[1]) / len]
      let bd = NEAR
      segs.forEach((s, i) => {
        const dd = segDist(c, s.a, s.b)
        if (Math.abs(cross(ou, s.u)) < 0.2 && dd <= bd) { bd = dd; wi = i }
      })
    }
    const wall = out.walls[wi]
    const L = wall ? dist(wall.from, wall.to) : 0
    if (!wall || L < 0.1) { orphans++; continue }
    const kind = el.cat === 'window' ? 'window' : el.cat === 'opening' ? 'opening' : 'door'
    const width = Math.min(el.d[0], L)
    const bottom = el.m[13] - el.d[1] / 2 - floorY
    const sill = bottom < 0.05 ? 0 : bottom
    const height = Math.min(el.d[1], (wall.height ?? Infinity) - sill)
    const along = ((c[0] - wall.from[0]) * (wall.to[0] - wall.from[0]) + (c[1] - wall.from[1]) * (wall.to[1] - wall.from[1])) / L
    // Doors wider than a single leaf are double or sliding patio doors, and so is glass down to the
    // floor; RoomPlan's "opening" is a gap with no door, which crib calls a passage ('hatch').
    const type: OpeningType = kind === 'opening' ? 'hatch'
      : kind === 'window' ? (sill < 0.3 && height > 1.8 ? 'french' : 'window')
      : width > 1.6 ? 'french' : 'door'
    // RoomPlan sometimes lets an opening poke past the end of its wall
    const offset = round(Math.min(L - width / 2, Math.max(width / 2, along)))
    if (out.openings.some((o) => o.wall === wall.id && Math.abs(o.offset - offset) < 0.1)) continue // seen from both rooms
    counts[kind]++
    out.openings.push({
      id: `${pre}_o${out.openings.length + 1}`, wall: wall.id, type, offset,
      width: round(width), height: round(height), sill: round(sill),
      ...(kind === 'window' ? { exterior: true } : {}),
    })
  }

  // ---- rooms: one per scan
  const sections = (o: Obj) => arr(o.sections).flatMap((s) => {
    const c = isObj(s) ? vec3(s.center) : null
    return isObj(s) && tag(s.label) && (!isNum(s.story) || s.story === story) ? [{ label: tag(s.label), at: c && turn(c[0], c[2]) }] : []
  })
  const names = new Map<string, number>()
  for (const scan of scans.length ? scans : [src]) {
    if ((isNum(scan.story) ? scan.story : story) !== story) continue
    const mine = (k: Kind) => (scan === src ? all[k] : read(scan, k, { n: 0 }).filter(here).map(turned))
    const polygon = outline(mine('floors'), mine('walls'))
    if (polygon.length < 3) continue
    const own = sections(scan)
    const labels = (own.length ? own : sections(src).filter((s) => s.at && pointInPoly(s.at, polygon))).map((s) => s.label)
    const [type, base] = roomKind(new Set(mine('objects').map((o) => o.cat)), labels, polyArea(polygon))
    const k = (names.get(base) ?? 0) + 1
    names.set(base, k)
    out.rooms.push({
      id: `${pre}_r${out.rooms.length + 1}`, name: k > 1 ? `${base} ${k}` : base, type, polygon,
      floor: ['bathroom', 'wc', 'kitchen', 'laundry'].includes(type) ? 'tile' : 'parquet', wallColor: '#efeae2', ceiling: true,
    })
  }

  // ---- furniture
  const skipped: string[] = []
  const fit = (v: number, size: number) => round(Math.min(2, Math.max(0.5, v / size)), 100)
  for (const el of all.objects) {
    const at: Vec2 = [el.m[12], el.m[14]]
    const room = out.rooms.find((r) => pointInPoly(at, r.polygon)) ?? (out.rooms.length === 1 ? out.rooms[0] : undefined)
    const id = pick(el, room?.type, el.m[13] - el.d[1] / 2 - floorY)
    const entry = id ? CATALOG[id] : undefined
    if (!entry) { skipped.push(el.cat || 'unknown'); continue }
    out.items.push({
      catalog: entry.id,
      position: [at[0], opts.elevation ?? 0, at[1]],
      // catalog items face +z like RoomPlan objects: this yaw turns +z onto the object's +z
      rotationY: round(Math.atan2(el.m[8], el.m[10]), 10000),
      // wall cabinets are modelled at their mounting height, which stretching would move
      scale: [fit(el.d[0], entry.size[0]), entry.id.startsWith('kitchen_wall') ? 1 : fit(el.d[1], entry.size[1]), fit(el.d[2], entry.size[2])],
    })
  }

  // ---- move the plan so its corner sits at (0.5, 0.5), like a drawn plan
  const pts = [...out.walls.flatMap((w) => [w.from, w.to]), ...out.rooms.flatMap((r) => r.polygon)]
  if (!pts.length) pts.push(...out.items.map((i): Vec2 => [i.position[0], i.position[2]]))
  const dx = pts.length ? 0.5 - Math.min(...pts.map((p) => p[0])) : 0
  const dy = pts.length ? 0.5 - Math.min(...pts.map((p) => p[1])) : 0
  const mv = (p: Vec2): Vec2 => [round(p[0] + dx), round(p[1] + dy)]
  for (const w of out.walls) { w.from = mv(w.from); w.to = mv(w.to) }
  for (const r of out.rooms) r.polygon = r.polygon.map(mv)
  for (const i of out.items) { const [x, z] = mv([i.position[0], i.position[2]]); i.position = [x, i.position[1], z] }

  const kinds = [...new Set(skipped)].join(', ')
  out.notes.push(
    `Imported ${plural(out.walls.length, 'wall')}, ${plural(counts.door, 'door')}, ${plural(counts.window, 'window')}, ` +
    (counts.opening ? `${plural(counts.opening, 'passage')}, ` : '') +
    `${plural(out.items.length, 'object')}${skipped.length ? ` (${skipped.length} skipped: ${kinds})` : ''}`,
  )
  if (!out.walls.length) out.notes.push('The scan has no walls.')
  if (Math.abs(phi) > 0.01) out.notes.push(`Turned the scan by ${round((Math.abs(phi) * 180) / Math.PI, 10)}° so the walls line up with the plan.`)
  if (curved) out.notes.push(`${plural(curved, 'curved wall')} drawn straight, end to end.`)
  if (orphans) out.notes.push(`${orphans} ${orphans === 1 ? 'door or window' : 'doors or windows'} not on any wall left out.`)
  if (elsewhere) out.notes.push(`Several storeys: imported storey ${story} only (${plural(elsewhere, 'element')} on other storeys left out).`)
  if (bad.n) out.notes.push(`${plural(bad.n, 'unreadable element')} skipped.`)
}

/** Both ends of a surface on the floor plan: centre ± half its width along local +x. */
function ends({ m, d }: El): [Vec2, Vec2] {
  const len = Math.hypot(m[0], m[2]) || 1, hx = (m[0] / len) * d[0] / 2, hz = (m[2] / len) * d[0] / 2
  return [[m[12] - hx, m[14] - hz], [m[12] + hx, m[14] + hz]]
}

function segDist(p: Vec2, a: Vec2, b: Vec2) {
  const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy
  const t = l2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2)) : 0
  return Math.hypot(p[0] - a[0] - dx * t, p[1] - a[1] - dy * t)
}

/** Where the line p + t·u crosses the line q + s·v; null within ~10° of parallel. */
function meet(p: Vec2, u: Vec2, q: Vec2, v: Vec2): Vec2 | null {
  const den = cross(u, v)
  if (Math.abs(den) < 0.17) return null
  const t = cross([q[0] - p[0], q[1] - p[1]], v) / den
  return [p[0] + u[0] * t, p[1] + u[1] * t]
}

/** Room outline: the floor's polygon (iOS 17+), else the walls walked end to end, else their hull. */
function outline(floors: El[], walls: El[]): Vec2[] {
  const polys = floors.map(({ m, d, corners }) => {
    // floor corners are in the floor's own plane, whose local z is the world's up
    const cs: V3[] = corners.length >= 3 ? corners : [[-d[0] / 2, -d[1] / 2, 0], [d[0] / 2, -d[1] / 2, 0], [d[0] / 2, d[1] / 2, 0], [-d[0] / 2, d[1] / 2, 0]]
    return cs.map(([x, y, z]): Vec2 => [m[12] + m[0] * x + m[4] * y + m[8] * z, m[14] + m[2] * x + m[6] * y + m[10] * z])
  }).filter((p) => polyArea(p) > 0.1).sort((p, q) => polyArea(q) - polyArea(p))
  if (polys[0]) return polys[0]
  const segs = walls.filter((w) => w.d[0] >= 0.05).map(ends)
  return loop(segs) ?? hull(segs.flat())
}

function loop(segs: [Vec2, Vec2][]): Vec2[] | null {
  if (segs.length < 3) return null
  const rest = segs.slice(1), out: Vec2[] = [segs[0][0]]
  let at = segs[0][1]
  while (dist(at, out[0]) > SNAP) {
    const i = rest.findIndex((s) => dist(s[0], at) <= SNAP || dist(s[1], at) <= SNAP)
    if (i < 0) return null
    const [s] = rest.splice(i, 1)
    out.push(at)
    at = dist(s[0], at) <= SNAP ? s[1] : s[0]
  }
  return out.length >= 3 ? out : null
}

function hull(pts: Vec2[]): Vec2[] {
  const side = (o: Vec2, a: Vec2, b: Vec2) => cross([a[0] - o[0], a[1] - o[1]], [b[0] - o[0], b[1] - o[1]])
  const half = (ps: Vec2[]) => ps.reduce<Vec2[]>((h, p) => {
    while (h.length >= 2 && side(h[h.length - 2], h[h.length - 1], p) <= 0) h.pop()
    h.push(p)
    return h
  }, [])
  const sorted = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1])
  return sorted.length < 3 ? [] : [...half(sorted).slice(0, -1), ...half(sorted.reverse()).slice(0, -1)]
}

const LABELS: Record<string, [RoomType, string]> = {
  bedroom: ['bedroom', 'Bedroom'], bathroom: ['bathroom', 'Bathroom'], kitchen: ['kitchen', 'Kitchen'],
  livingRoom: ['living', 'Living room'], diningRoom: ['living', 'Dining room'],
}

function byObjects(c: Set<string>, area: number): [RoomType, string] | undefined {
  if (c.has('bed')) return LABELS.bedroom
  if (c.has('toilet') && !c.has('bathtub') && !c.has('sink') && area < 2.5) return ['wc', 'WC']
  if (c.has('toilet') || c.has('bathtub')) return LABELS.bathroom
  if (['stove', 'oven', 'refrigerator', 'dishwasher'].some((k) => c.has(k))) return LABELS.kitchen
  if (c.has('sofa') || c.has('television')) return LABELS.livingRoom
  if (c.has('washerDryer')) return ['laundry', 'Laundry']
  return undefined
}

/** RoomPlan's own room label settles it when there is one; several (open plan) only name the room
 *  and the furniture decides its type. */
function roomKind(cats: Set<string>, labels: string[], area: number): [RoomType, string] {
  const known = [...new Set(labels)].filter((l) => l in LABELS)
  if (known.length === 1) return LABELS[known[0]]
  const [type, name] = byObjects(cats, area) ?? (known.length ? LABELS[known[0]] : LABELS.livingRoom)
  return [type, known.length ? known.map((l) => LABELS[l][1]).join(' / ') : name]
}

const nearest = (ids: string[], w: number) =>
  ids.reduce((a, b) => (Math.abs(CATALOG[b].size[0] - w) < Math.abs(CATALOG[a].size[0] - w) ? b : a))

/** Catalog entry for a RoomPlan object; null for what the catalog has nothing like (fireplace, stairs). */
function pick({ cat, d: [w, h, dp], attrs }: El, room: RoomType | undefined, lift: number): string | null {
  switch (cat) {
    case 'bed': return nearest(['bed_single', 'bed_double', 'bed_queen', 'bed_king'], w)
    case 'sofa': return attrs.SofaType === 'singleSeat' || w < 1.2 ? 'armchair' : w < 1.9 ? 'sofa_2' : 'sofa_3'
    case 'table':
      if (h < 0.55 || attrs.TableType === 'coffee') return w < 0.6 ? 'side_table' : 'coffee_table'
      // small square tables come out closer as the round one than as a squashed 1.8 m one
      return attrs.TableShapeType === 'circularElliptic' || (w < 1.3 && Math.abs(w - dp) < 0.3) ? 'dining_table_round' : 'dining_table'
    case 'chair': return attrs.ChairType === 'swivel' ? 'office_chair' : 'dining_chair'
    case 'storage':
      if (lift > 1) return nearest(['kitchen_wall', 'kitchen_wall_120'], w) // hung on the wall
      if (h >= 1.5) return attrs.StorageType === 'shelf' ? 'bookshelf' : nearest(['wardrobe_2', 'wardrobe_3'], w)
      if (room === 'kitchen') return nearest(['kitchen_base', 'kitchen_base_120'], w)
      if (room === 'bedroom' && w < 0.7 && h < 0.8) return 'nightstand'
      return w >= 1.3 ? 'sideboard' : 'dresser'
    case 'refrigerator': return 'fridge'
    case 'stove': case 'oven': return 'stove'
    case 'dishwasher': return 'kitchen_base'
    case 'washerDryer': return 'washer'
    case 'sink': return room === 'bathroom' || room === 'wc' ? 'vanity' : 'sink_unit'
    case 'toilet': return 'toilet'
    case 'bathtub': return 'bathtub'
    case 'television': return 'tv_unit'
    default: return null
  }
}
