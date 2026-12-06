// CAD exchange: the plan as DXF for drafting tools and contractors, and as IFC4 for BIM software.
// Both are plain-text formats, so they are written by hand rather than through a library.
// Both flip plan y: the plan's y points to the front (down the screen), CAD and IFC y point up,
// and without the flip every drawing would come out mirrored.
import { CATALOG } from './catalog'
import { pointInPoly, polyArea, wallLength } from './geometry'
import { t } from './i18n'
import { effectiveLevel } from './structure'
import type { Design, DesignItem, HousePlan, Level, Opening, Room, Vec2, Wall } from './types'

// ---- shared geometry --------------------------------------------------------------------------

const isWindow = (o: Opening) => o.type === 'window' || o.type === 'glassblock'
const roomName = (design: Design, r: Room) => design.rooms?.[r.id]?.name ?? r.name

/** A wall's length, direction `u`, left normal `n`, and `at(s, d)`: the plan point `s` along it and `d` to its left. */
function wallFrame(w: Wall) {
  const L = wallLength(w)
  const u: Vec2 = L ? [(w.to[0] - w.from[0]) / L, (w.to[1] - w.from[1]) / L] : [1, 0]
  const n: Vec2 = [-u[1], u[0]]
  const at = (s: number, d = 0): Vec2 => [w.from[0] + u[0] * s + n[0] * d, w.from[1] + u[1] * s + n[1] * d]
  return { L, u, n, at }
}

/** Where an opening cuts the wall, clamped to the wall's length. */
const span = (o: Opening, L: number): [number, number] => [Math.max(0, o.offset - o.width / 2), Math.min(L, o.offset + o.width / 2)]

/** Stretches of wall left standing in plan view: every opening is a gap, since the plan is cut
 *  at about a metre above the floor, through doors and windows alike. */
function solidSpans(w: Wall, L: number, openings: Opening[]): [number, number][] {
  const out: [number, number][] = []
  let cursor = 0
  for (const o of openings.filter((o) => o.wall === w.id).sort((a, b) => a.offset - b.offset)) {
    const [a, b] = span(o, L)
    if (a - cursor > 1e-3) out.push([cursor, a])
    cursor = Math.max(cursor, b)
  }
  if (L - cursor > 1e-3) out.push([cursor, L])
  return out
}

function centroid(poly: Vec2[]): Vec2 {
  let a = 0, cx = 0, cy = 0
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const f = poly[j][0] * poly[i][1] - poly[i][0] * poly[j][1]
    a += f; cx += (poly[j][0] + poly[i][0]) * f; cy += (poly[j][1] + poly[i][1]) * f
  }
  if (Math.abs(a) < 1e-9) return poly[0] ?? [0, 0]
  return [cx / (3 * a), cy / (3 * a)]
}

/** A furniture piece as a box: catalog footprint times scale, and the true vertical extent of its
 *  parts (a wall cabinet sits at 1.5 m, not on the floor). */
function furniture(it: DesignItem) {
  const e = CATALOG[it.catalog]
  if (!e) return null
  const ys = e.parts.length ? e.parts.flatMap((p) => [p.pos[1] - p.size[1] / 2, p.pos[1] + p.size[1] / 2]) : [0, e.size[1]]
  const w = e.size[0] * it.scale[0], d = e.size[2] * it.scale[2]
  const c = Math.cos(it.rotationY), s = Math.sin(it.rotationY)
  // three.js rotation about +y maps local (x, z) to world (x·c + z·s, −x·s + z·c); world z is plan y
  const corner = (lx: number, lz: number): Vec2 => [it.position[0] + lx * c + lz * s, it.position[2] - lx * s + lz * c]
  return {
    entry: e, name: it.name ?? t(e.name), w, d,
    z0: Math.min(...ys) * it.scale[1], z1: Math.max(...ys) * it.scale[1],
    footprint: [corner(-w / 2, -d / 2), corner(w / 2, -d / 2), corner(w / 2, d / 2), corner(-w / 2, d / 2)],
  }
}

// ---- DXF ---------------------------------------------------------------------------------------
// AutoCAD R12 (AC1009): the oldest format every CAD package still opens, and the most forgiving —
// no handles or object dictionaries needed. R12 has no units header ($INSUNITS is R2000+), so the
// convention is stated instead: one drawing unit = one metre.
// Levels are laid out side by side along x, 2 m apart, left to right in plan order, each titled on
// the TITLES layer; the first level keeps its plan coordinates (with y flipped).

const LAYERS: [string, number][] = [ // name, AutoCAD colour index
  ['WALLS', 7], ['DOORS', 30], ['WINDOWS', 5], ['ROOMS', 8], ['FURNITURE', 3], ['DIMENSIONS', 1], ['TITLES', 7],
]
const LEVEL_GAP = 2
/** Openings with a hinged leaf, drawn with a swing arc; garage doors roll up and passages have no leaf. */
const swings = (o: Opening) => o.type === 'door' || o.type === 'french'

type Prim =
  | { k: 'poly'; layer: string; pts: Vec2[] }
  | { k: 'line'; layer: string; a: Vec2; b: Vec2 }
  | { k: 'arc'; layer: string; c: Vec2; r: number; from: Vec2; to: Vec2 } // from/to: plan directions, ≤ 180° apart
  | { k: 'text'; layer: string; at: Vec2; h: number; s: string; rot?: number; centred?: boolean } // rot: CAD degrees

/** One level's drawing in plan coordinates. */
function levelPrims(plan: HousePlan, design: Design, level: Level): Prim[] {
  const { walls, openings } = effectiveLevel(plan, design, level.id)
  const out: Prim[] = []
  const poly = (layer: string, pts: Vec2[]) => out.push({ k: 'poly', layer, pts })
  const line = (layer: string, a: Vec2, b: Vec2) => out.push({ k: 'line', layer, a, b })
  const text = (layer: string, at: Vec2, h: number, s: string, rot = 0) => out.push({ k: 'text', layer, at, h, s, rot, centred: true })
  const inRoom = (p: Vec2) => level.rooms.some((r) => pointInPoly(p, r.polygon))

  const wallPts: Vec2[] = []
  for (const w of walls) {
    const { L, u, n, at } = wallFrame(w)
    if (L < 1e-3) continue
    const h = w.thickness / 2
    const rect = (a: number, b: number): Vec2[] => [at(a, -h), at(b, -h), at(b, h), at(a, h)]
    for (const [a, b] of solidSpans(w, L, openings)) { const r = rect(a, b); poly('WALLS', r); wallPts.push(...r) }
    for (const o of openings) {
      if (o.wall !== w.id) continue
      const [a, b] = span(o, L)
      if (b - a < 1e-3) continue
      if (isWindow(o)) { poly('WINDOWS', rect(a, b)); line('WINDOWS', at(a), at(b)); continue }
      poly('DOORS', rect(a, b))
      if (!swings(o)) continue
      // swing to the left of the wall, unless only the right side is indoors (front doors open inwards)
      const side = !inRoom(at(o.offset, h + 0.3)) && inRoom(at(o.offset, -h - 0.3)) ? -1 : 1
      const open: Vec2 = [n[0] * side, n[1] * side]
      const leaves = o.type === 'french' && b - a >= 1.1 ? 2 : 1 // wide french windows are pairs
      const r = (b - a) / leaves
      const leaf = (hinge: Vec2, toward: Vec2) => {
        line('DOORS', hinge, [hinge[0] + open[0] * r, hinge[1] + open[1] * r])
        out.push({ k: 'arc', layer: 'DOORS', c: hinge, r, from: toward, to: open })
      }
      leaf(at(a, side * h), u)
      if (leaves === 2) leaf(at(b, side * h), [-u[0], -u[1]])
    }
  }

  for (const r of level.rooms) {
    if (r.polygon.length < 3) continue
    poly('ROOMS', r.polygon)
    const c = centroid(r.polygon)
    // shrink labels to fit narrow rooms (corridors, landings) instead of spilling over the walls
    const xs = r.polygon.map((p) => p[0])
    const fit = (s: string, max: number) => Math.max(0.08, Math.min(max, (Math.max(...xs) - Math.min(...xs)) / (0.7 * s.length)))
    const name = roomName(design, r), area = `${polyArea(r.polygon).toFixed(2)} m²`
    const hn = fit(name, 0.25), ha = fit(area, 0.18)
    text('ROOMS', [c[0], c[1] - hn * 0.7], hn, name)
    text('ROOMS', [c[0], c[1] + ha * 0.8], ha, area)
  }

  for (const it of design.items) {
    const f = it.level === level.id ? furniture(it) : null
    if (!f) continue
    poly('FURNITURE', f.footprint)
    // plan y is flipped, so a rotation that turns clockwise on screen is counter-clockwise in CAD;
    // keep the label within ±90° so it never reads upside down
    let deg = ((it.rotationY * 180) / Math.PI) % 360
    if (deg > 90) deg -= 180; else if (deg <= -90) deg += 180
    text('FURNITURE', [it.position[0], it.position[2]], Math.min(0.1, f.d / 3), f.name, deg)
  }

  // overall dimensions of the walls, below and left of the plan, clear of balconies and terraces
  if (wallPts.length) {
    const xs = wallPts.map((p) => p[0]), ys = wallPts.map((p) => p[1])
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]
    const all = level.rooms.flatMap((r) => r.polygon)
    const left = Math.min(x0, ...all.map((p) => p[0])), bottom = Math.max(y1, ...all.map((p) => p[1]))
    const dim = (a: Vec2, b: Vec2, off: Vec2, rot: number) => {
      const a2: Vec2 = [a[0] + off[0], a[1] + off[1]], b2: Vec2 = [b[0] + off[0], b[1] + off[1]]
      line('DIMENSIONS', a, a2); line('DIMENSIONS', b, b2); line('DIMENSIONS', a2, b2)
      for (const p of [a2, b2]) line('DIMENSIONS', [p[0] - 0.08, p[1] + 0.08], [p[0] + 0.08, p[1] - 0.08]) // architectural ticks
      const len = Math.hypot(b[0] - a[0], b[1] - a[1])
      const k = 1 + 0.2 / Math.hypot(off[0], off[1])
      text('DIMENSIONS', [(a[0] + b[0]) / 2 + off[0] * k, (a[1] + b[1]) / 2 + off[1] * k], 0.2, len.toFixed(2), rot)
    }
    dim([x0, y1], [x1, y1], [0, bottom - y1 + 0.8], 0)
    dim([x0, y0], [x0, y1], [left - x0 - 0.8, 0], 90)
    out.push({ k: 'text', layer: 'TITLES', at: [x0, y0 - 0.8], h: 0.4, s: level.name })
  }
  return out
}

/** R12 text is in the drawing's code page (ANSI_1252). Latin-1 letters (é, è, à, ç, ², …) are the
 *  same code in both, so they stay as they are and are written out as single bytes; anything else
 *  becomes \U+XXXX, the escape AutoCAD and LibreCAD decode for characters outside the code page. */
function dxfText(s: string) {
  let out = ''
  for (const ch of s.replace(/[\r\n\t]+/g, ' ')) {
    const c = ch.codePointAt(0)!
    out += (c >= 0x20 && c < 0x7f) || (c >= 0xa0 && c <= 0xff) ? ch : c <= 0xffff ? `\\U+${c.toString(16).toUpperCase().padStart(4, '0')}` : '?'
  }
  return out
}

const dxfNum = (v: number) => String(Number(v.toFixed(4)) || 0)
/** Appends one group-code/value pair; codes are right-aligned in three columns, as AutoCAD writes them. */
const pairs = (out: string[]) => (code: number, v: string | number) => out.push(String(code).padStart(3), typeof v === 'number' ? dxfNum(v) : v)

/** The plan as an R12 DXF. Every character is below U+0100 and stands for one byte in code page
 *  1252: write it with a Latin-1 encoder (see `downloadDXF`), not as UTF-8. */
export function toDXF(plan: HousePlan, design: Design): string {
  const ents: string[] = []
  const g = pairs(ents)
  const ext = [Infinity, Infinity, -Infinity, -Infinity]
  const xy = (p: Vec2, cx = 10) => {
    g(cx, p[0]); g(cx + 10, p[1]); g(cx + 20, 0)
    ext[0] = Math.min(ext[0], p[0]); ext[1] = Math.min(ext[1], p[1]); ext[2] = Math.max(ext[2], p[0]); ext[3] = Math.max(ext[3], p[1])
  }
  const angle = (v: Vec2) => (((Math.atan2(v[1], v[0]) * 180) / Math.PI) + 360) % 360

  let right = -Infinity // right edge of what is drawn so far
  for (const level of plan.levels) {
    const prims = levelPrims(plan, design, level)
    const pts = prims.flatMap((p) => (p.k === 'poly' ? p.pts : p.k === 'line' ? [p.a, p.b] : p.k === 'arc' ? [p.c] : [p.at]))
    if (!pts.length) continue
    const minX = Math.min(...pts.map((p) => p[0])), maxX = Math.max(...pts.map((p) => p[0]))
    const dx = right === -Infinity ? 0 : right + LEVEL_GAP - minX
    right = maxX + dx
    const P = (p: Vec2): Vec2 => [p[0] + dx, -p[1]]
    for (const p of prims) {
      g(0, p.k === 'poly' ? 'POLYLINE' : p.k.toUpperCase()); g(8, p.layer)
      if (p.k === 'poly') {
        g(66, 1); g(10, 0); g(20, 0); g(30, 0); g(70, 1) // closed; the point is a required dummy
        for (const v of p.pts) { g(0, 'VERTEX'); g(8, p.layer); xy(P(v)) }
        g(0, 'SEQEND'); g(8, p.layer)
      } else if (p.k === 'line') {
        xy(P(p.a)); xy(P(p.b), 11)
      } else if (p.k === 'arc') {
        // flip the directions with the drawing; DXF arcs always run counter-clockwise
        const f: Vec2 = [p.from[0], -p.from[1]], e: Vec2 = [p.to[0], -p.to[1]]
        const ccw = f[0] * e[1] - f[1] * e[0] > 0
        xy(P(p.c)); g(40, p.r); g(50, angle(ccw ? f : e)); g(51, angle(ccw ? e : f))
      } else {
        xy(P(p.at)); g(40, p.h); g(1, dxfText(p.s))
        if (p.rot) g(50, p.rot)
        if (p.centred) { g(72, 1); xy(P(p.at), 11); g(73, 2) } // middle-centre on the anchor
      }
    }
  }
  if (ext[0] > ext[2]) ext.splice(0, 4, 0, 0, 0, 0)

  const head: string[] = []
  const h = pairs(head)
  const vars: [string, [number, string | number][]][] = [
    ['$ACADVER', [[1, 'AC1009']]], ['$DWGCODEPAGE', [[3, 'ANSI_1252']]],
    ['$INSBASE', [[10, 0], [20, 0], [30, 0]]],
    ['$EXTMIN', [[10, ext[0]], [20, ext[1]], [30, 0]]], ['$EXTMAX', [[10, ext[2]], [20, ext[3]], [30, 0]]],
    ['$LUNITS', [[70, 2]]], ['$LUPREC', [[70, 2]]],
  ]
  h(0, 'SECTION'); h(2, 'HEADER')
  for (const [name, vals] of vars) { h(9, name); for (const [c, v] of vals) h(c, v) }
  h(0, 'ENDSEC')
  h(0, 'SECTION'); h(2, 'TABLES')
  h(0, 'TABLE'); h(2, 'LTYPE'); h(70, 1)
  h(0, 'LTYPE'); h(2, 'CONTINUOUS'); h(70, 0); h(3, 'Solid line'); h(72, 65); h(73, 0); h(40, 0)
  h(0, 'ENDTAB')
  h(0, 'TABLE'); h(2, 'LAYER'); h(70, LAYERS.length + 1)
  for (const [name, color] of [['0', 7] as [string, number], ...LAYERS]) { h(0, 'LAYER'); h(2, name); h(70, 0); h(62, color); h(6, 'CONTINUOUS') }
  h(0, 'ENDTAB')
  h(0, 'TABLE'); h(2, 'STYLE'); h(70, 1)
  h(0, 'STYLE'); h(2, 'STANDARD'); h(70, 0); h(40, 0); h(41, 1); h(50, 0); h(71, 0); h(42, 0.2); h(3, 'txt'); h(4, '')
  h(0, 'ENDTAB')
  h(0, 'ENDSEC')
  return [...head, '  0', 'SECTION', '  2', 'ENTITIES', ...ents, '  0', 'ENDSEC', '  0', 'EOF', ''].join('\r\n')
}

// ---- IFC4 --------------------------------------------------------------------------------------
// One IfcBuildingStorey per level. Each wall is one IfcWall (an extruded rectangle along its axis)
// with an IfcOpeningElement void per opening, filled by an IfcDoor or IfcWindow — BIM tools then
// know the door belongs in that hole. Rooms become an IfcSpace (extruded to the storey height) and
// an IfcSlab floor under it. Furniture is an IfcFurniture box. GlobalIds are hashed from the plan
// and element ids, so exporting the same house twice gives the same ids and viewers can diff.

const B64 = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz_$'

/** 128-bit hash (cyrb128) of `key`, written in the 22-character IFC base64 form. */
export function ifcGuid(key: string): string {
  let h1 = 1779033703, h2 = 3144134277, h3 = 1013904242, h4 = 2773480762
  for (let i = 0; i < key.length; i++) {
    const k = key.charCodeAt(i)
    h1 = h2 ^ Math.imul(h1 ^ k, 597399067)
    h2 = h3 ^ Math.imul(h2 ^ k, 2869860233)
    h3 = h4 ^ Math.imul(h3 ^ k, 951274213)
    h4 = h1 ^ Math.imul(h4 ^ k, 2716044179)
  }
  h1 = Math.imul(h3 ^ (h1 >>> 18), 597399067)
  h2 = Math.imul(h4 ^ (h2 >>> 22), 2869860233)
  h3 = Math.imul(h1 ^ (h3 >>> 17), 951274213)
  h4 = Math.imul(h2 ^ (h4 >>> 19), 2716044179)
  h1 ^= h2 ^ h3 ^ h4; h2 ^= h1; h3 ^= h1; h4 ^= h1
  let n = 0n
  for (const x of [h1, h2, h3, h4]) n = (n << 32n) | BigInt(x >>> 0)
  // 22 base-64 digits hold 132 bits; the leading digit carries the top 2 of the 128, so it is 0–3
  let s = ''
  for (let i = 0; i < 22; i++) { s = B64[Number(n & 63n)] + s; n >>= 6n }
  return s
}

/** STEP string: quotes doubled, non-ASCII as \X2\ (UTF-16) or \X4\ (beyond the BMP). */
function stepStr(s: string) {
  let out = ''
  for (const ch of s) {
    const c = ch.codePointAt(0)!
    if (c < 0x20) out += ' '
    else if (c < 0x7f) out += ch === "'" ? "''" : ch === '\\' ? '\\\\' : ch
    else out += c > 0xffff ? `\\X4\\${c.toString(16).toUpperCase().padStart(8, '0')}\\X0\\` : `\\X2\\${c.toString(16).toUpperCase().padStart(4, '0')}\\X0\\`
  }
  return `'${out}'`
}

/** STEP reals must carry a decimal point ("2." not "2"). */
const real = (v: number) => { const s = String(Number(v.toFixed(6)) || 0); return s.includes('.') ? s : `${s}.` }

const FURNITURE_TYPES: [RegExp, string][] = [
  [/bed/, 'BED'], [/sofa/, 'SOFA'], [/chair/, 'CHAIR'], [/desk/, 'DESK'], [/table/, 'TABLE'], [/shel/, 'SHELF'],
]

export function toIFC(plan: HousePlan, design: Design, opts: { author?: string; now?: Date } = {}): string {
  const now = opts.now ?? new Date()
  const lines: string[] = []
  const add = (s: string) => { lines.push(`#${lines.length + 1}=${s};`); return `#${lines.length}` }
  // points, directions, placements and profiles are pure values: write each distinct one once
  const shared = new Map<string, string>()
  const geo = (s: string) => { let r = shared.get(s); if (!r) shared.set(s, (r = add(s))); return r }
  const used = new Set<string>()
  const guid = (key: string) => {
    let g = ifcGuid(`${plan.id}/${key}`)
    while (used.has(g)) g = ifcGuid(`${g}+`)
    used.add(g)
    return `'${g}'`
  }

  const pt = (...c: number[]) => geo(`IFCCARTESIANPOINT((${c.map(real).join(',')}))`)
  const dir = (...c: number[]) => geo(`IFCDIRECTION((${c.map(real).join(',')}))`)
  // IFC4 wants Axis and RefDirection both given or both left out
  const place = (o: number[] = [0, 0, 0], x?: Vec2) => geo(`IFCAXIS2PLACEMENT3D(${pt(...o)},${x ? `${dir(0, 0, 1)},${dir(x[0], x[1], 0)}` : '$,$'})`)
  const local = (rel: string | null, o?: number[], x?: Vec2) => add(`IFCLOCALPLACEMENT(${rel ?? '$'},${place(o, x)})`)
  const P = (p: Vec2): Vec2 => [p[0], -p[1]] // plan → IFC (y flipped, z up)

  const ts = Math.floor(now.getTime() / 1000)
  const org = add(`IFCORGANIZATION($,'crib',$,$,$)`)
  const person = add(`IFCPERSON($,${stepStr(opts.author || 'crib')},$,$,$,$,$,$)`)
  const app = add(`IFCAPPLICATION(${org},'1.0','crib','crib')`)
  const oh = add(`IFCOWNERHISTORY(${add(`IFCPERSONANDORGANIZATION(${person},${org},$)`)},${app},$,.ADDED.,${ts},$,$,${ts})`)

  const units = [['LENGTHUNIT', 'METRE'], ['AREAUNIT', 'SQUARE_METRE'], ['VOLUMEUNIT', 'CUBIC_METRE'], ['PLANEANGLEUNIT', 'RADIAN']]
    .map(([kind, name]) => add(`IFCSIUNIT(*,.${kind}.,$,.${name}.)`))
  const ctx = add(`IFCGEOMETRICREPRESENTATIONCONTEXT($,'Model',3,1.E-05,${place()},$)`)
  const body = add(`IFCGEOMETRICREPRESENTATIONSUBCONTEXT('Body','Model',*,*,*,*,${ctx},$,.MODEL_VIEW.,$)`)

  const shape = (solid: string) => add(`IFCPRODUCTDEFINITIONSHAPE($,$,(${add(`IFCSHAPEREPRESENTATION(${body},'Body','SweptSolid',(${solid}))`)}))`)
  const extrude = (profile: string, depth: number, o?: number[]) => add(`IFCEXTRUDEDAREASOLID(${profile},${place(o)},${dir(0, 0, 1)},${real(depth)})`)
  /** Box of x × y centred on `o` in plan, rising `z` from it. */
  const box = (x: number, y: number, z: number, o?: number[]) =>
    shape(extrude(geo(`IFCRECTANGLEPROFILEDEF(.AREA.,$,${geo(`IFCAXIS2PLACEMENT2D(${pt(0, 0)},$)`)},${real(Math.max(x, 1e-3))},${real(Math.max(y, 1e-3))})`), Math.max(z, 1e-3), o))
  const outline = (poly: Vec2[]) => {
    const ring = poly.length > 3 && poly[0][0] === poly.at(-1)![0] && poly[0][1] === poly.at(-1)![1] ? poly.slice(0, -1) : poly
    const ps = ring.map((p) => pt(...P(p)))
    return add(`IFCARBITRARYCLOSEDPROFILEDEF(.AREA.,$,${add(`IFCPOLYLINE((${[...ps, ps[0]].join(',')}))`)})`)
  }
  const product = (type: string, key: string, name: string, placement: string, rep: string, tail: string, objectType = '$') =>
    add(`${type}(${guid(key)},${oh},${stepStr(name)},$,${objectType},${placement},${rep},${tail})`)
  const rel = (type: string, key: string, a: string, b: string) => add(`${type}(${guid(key)},${oh},$,$,${a},${b})`)

  const project = add(`IFCPROJECT(${guid('project')},${oh},${stepStr(plan.name)},$,$,$,$,(${ctx}),${add(`IFCUNITASSIGNMENT((${units.join(',')}))`)})`)
  const sitePl = local(null)
  const site = product('IFCSITE', 'site', 'Site', sitePl, '$', '$,.ELEMENT.,$,$,$,$,$')
  const buildingPl = local(sitePl)
  const building = product('IFCBUILDING', 'building', plan.name, buildingPl, '$', '$,.ELEMENT.,$,$,$')
  rel('IFCRELAGGREGATES', 'project-site', project, `(${site})`)
  rel('IFCRELAGGREGATES', 'site-building', site, `(${building})`)

  const isExternal = new Map<string, string[]>() // "Pset_WallCommon|true" → elements
  const flag = (pset: string, v: boolean, el: string) => {
    const k = `${pset}|${v}`
    if (!isExternal.has(k)) isExternal.set(k, [])
    isExternal.get(k)!.push(el)
  }

  const storeys: string[] = []
  for (const level of plan.levels) {
    const lv = `level/${level.id}`
    const storeyPl = local(buildingPl, [0, 0, level.elevation])
    const storey = product('IFCBUILDINGSTOREY', lv, level.name, storeyPl, '$', `$,.ELEMENT.,${real(level.elevation)}`)
    storeys.push(storey)
    const contained: string[] = []
    const { walls, openings } = effectiveLevel(plan, design, level.id)

    for (const w of walls) {
      const { L: len, u } = wallFrame(w)
      if (len < 1e-3) continue
      const H = w.height ?? level.height
      // wall axis runs along local x from `from`; the profile is centred on it, so thickness is symmetric
      const wallPl = local(storeyPl, [...P(w.from), 0], P(u))
      const wall = product('IFCWALL', `${lv}/wall/${w.id}`, w.id, wallPl, box(len, w.thickness, H, [len / 2, 0, 0]), `$,${w.exterior ? '.SOLIDWALL.' : '.PARTITIONING.'}`)
      contained.push(wall)
      flag('Pset_WallCommon', w.exterior, wall)
      for (const o of openings) {
        if (o.wall !== w.id) continue
        const h = Math.min(o.height, H - o.sill)
        if (h < 1e-2 || o.width < 1e-2) continue
        const K = `${lv}/opening/${o.id}`
        const openPl = local(wallPl, [o.offset, 0, o.sill])
        // a little deeper than the wall so the boolean cut leaves no skin on either face
        const hole = product('IFCOPENINGELEMENT', K, o.id, openPl, box(o.width, w.thickness + 0.1, h), '$,.OPENING.')
        rel('IFCRELVOIDSELEMENT', `${K}/void`, wall, hole)
        if (o.type === 'hatch') continue // a passage is an empty hole
        const panel = box(o.width, Math.min(0.06, w.thickness), h)
        const fillPl = local(openPl)
        const ext = o.exterior ?? w.exterior
        const fill = isWindow(o)
          ? product('IFCWINDOW', `${K}/fill`, `${t('Fenêtre')} ${o.id}`, fillPl, panel, `$,${real(h)},${real(o.width)},.WINDOW.,${o.width > 1 ? '.DOUBLE_PANEL_VERTICAL.' : '.SINGLE_PANEL.'},$`, `'${o.type}'`)
          : product('IFCDOOR', `${K}/fill`, `${t('Porte')} ${o.id}`, fillPl, panel,
            `$,${real(h)},${real(o.width)},.DOOR.,${o.type === 'garage' ? '.ROLLINGUP.' : o.type === 'french' && o.width >= 1.1 ? '.DOUBLE_DOOR_SINGLE_SWING.' : '.SINGLE_SWING_LEFT.'},$`, `'${o.type}'`)
        rel('IFCRELFILLSELEMENT', `${K}/fills`, hole, fill)
        contained.push(fill)
        flag(isWindow(o) ? 'Pset_WindowCommon' : 'Pset_DoorCommon', ext, fill)
      }
    }

    const spaces: string[] = []
    for (const r of level.rooms) {
      if (r.polygon.length < 3) continue
      const K = `${lv}/room/${r.id}`
      const name = roomName(design, r)
      const kind = r.type === 'outdoor' ? '.EXTERNAL.' : r.type === 'garage' ? '.PARKING.' : '.INTERNAL.'
      const profile = outline(r.polygon)
      const space = product('IFCSPACE', K, name, local(storeyPl), shape(extrude(profile, level.height)), `${stepStr(name)},.ELEMENT.,${kind},$`, `'${r.type}'`)
      spaces.push(space)
      const q = [
        add(`IFCQUANTITYAREA('NetFloorArea',$,$,${real(polyArea(r.polygon))},$)`),
        add(`IFCQUANTITYLENGTH('Height',$,$,${real(level.height)},$)`),
      ]
      rel('IFCRELDEFINESBYPROPERTIES', `${K}/qto-rel`, `(${space})`, add(`IFCELEMENTQUANTITY(${guid(`${K}/qto`)},${oh},'Qto_SpaceBaseQuantities',$,$,(${q.join(',')}))`))
      // no floor over a stairwell: a room that sits in one of the level's floor holes is the void itself
      const c = centroid(r.polygon)
      if (level.slab > 0 && !(level.floorHoles ?? []).some((hole) => hole.length > 2 && pointInPoly(c, hole))) {
        contained.push(product('IFCSLAB', `${K}/slab`, `${t('Sol')} ${name}`, local(storeyPl), shape(extrude(profile, level.slab, [0, 0, -level.slab])), '$,.FLOOR.'))
      }
    }

    for (const it of design.items) {
      const f = it.level === level.id ? furniture(it) : null
      if (!f) continue
      const pl = local(storeyPl, [it.position[0], -it.position[2], it.position[1] - level.elevation], [Math.cos(it.rotationY), Math.sin(it.rotationY)])
      const type = FURNITURE_TYPES.find(([re]) => re.test(f.entry.id))?.[1] ?? 'NOTDEFINED'
      contained.push(product('IFCFURNITURE', `${lv}/item/${it.id}`, f.name, pl, box(f.w, f.d, f.z1 - f.z0, [0, 0, f.z0]), `$,.${type}.`, stepStr(f.entry.id)))
    }

    if (spaces.length) rel('IFCRELAGGREGATES', `${lv}/spaces`, storey, `(${spaces.join(',')})`)
    if (contained.length) rel('IFCRELCONTAINEDINSPATIALSTRUCTURE', `${lv}/contains`, `(${contained.join(',')})`, storey)
  }
  if (storeys.length) rel('IFCRELAGGREGATES', 'building-storeys', building, `(${storeys.join(',')})`)

  for (const [k, els] of isExternal) {
    const [pset, v] = k.split('|')
    const prop = add(`IFCPROPERTYSINGLEVALUE('IsExternal',$,IFCBOOLEAN(${v === 'true' ? '.T.' : '.F.'}),$)`)
    const ps = add(`IFCPROPERTYSET(${guid(`pset/${k}`)},${oh},'${pset}',$,(${prop}))`)
    rel('IFCRELDEFINESBYPROPERTIES', `pset/${k}/rel`, `(${els.join(',')})`, ps)
  }

  const file = `${plan.id || 'crib'}.ifc`
  return [
    'ISO-10303-21;', 'HEADER;',
    "FILE_DESCRIPTION(('ViewDefinition [DesignTransferView]'),'2;1');",
    `FILE_NAME(${stepStr(file)},'${now.toISOString().slice(0, 19)}',(${stepStr(opts.author || '')}),('crib'),'crib','crib','');`,
    "FILE_SCHEMA(('IFC4'));", 'ENDSEC;', 'DATA;', ...lines, 'ENDSEC;', 'END-ISO-10303-21;', '',
  ].join('\n')
}

// ---- SVG ---------------------------------------------------------------------------------------

const SVG_STYLE: Record<string, string> = {
  WALLS: 'fill="#1d1f24"', DOORS: 'fill="none" stroke="#b5651d"', WINDOWS: 'fill="#fff" stroke="#2f6fb5"',
  ROOMS: 'fill="none" stroke="#b9bcc4"', FURNITURE: 'fill="none" stroke="#6b6f78"', DIMENSIONS: 'fill="none" stroke="#c0392b"', TITLES: '',
}
const TEXT_FILL: Record<string, string> = { ROOMS: '#1d1f24', FURNITURE: '#6b6f78', DIMENSIONS: '#c0392b', TITLES: '#1d1f24' }

/** One level as an SVG drawing, white paper and dark ink, the same lines as the DXF. Plan y already
 *  points down, as SVG's does. Sized at 1:50 (2 cm a metre), so it prints to scale. */
export function toSVG(plan: HousePlan, design: Design, levelId: string): string {
  const level = plan.levels.find((l) => l.id === levelId)
  const prims = level ? levelPrims(plan, design, level) : []
  const pts = prims.flatMap((p) => p.k === 'poly' ? p.pts : p.k === 'line' ? [p.a, p.b] : p.k === 'arc' ? [[p.c[0] - p.r, p.c[1] - p.r], [p.c[0] + p.r, p.c[1] + p.r]] as Vec2[] : [p.at])
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1])
  const [x0, y0] = pts.length ? [Math.min(...xs) - 0.5, Math.min(...ys) - 0.7] : [0, 0]
  const [w, h] = pts.length ? [Math.max(...xs) + 0.5 - x0, Math.max(...ys) + 0.5 - y0] : [1, 1]
  const n = (v: number) => Number(v.toFixed(3))
  const xml = (s: string) => s.replace(/[&<>"]/g, (c) => `&${({ '&': 'amp', '<': 'lt', '>': 'gt', '"': 'quot' } as const)[c as '&']};`)
  const body = prims.map((p) => {
    if (p.k === 'poly') return `<path ${SVG_STYLE[p.layer]} d="M${p.pts.map((q) => `${n(q[0])} ${n(q[1])}`).join('L')}Z"/>`
    if (p.k === 'line') return `<path ${SVG_STYLE[p.layer]} d="M${n(p.a[0])} ${n(p.a[1])}L${n(p.b[0])} ${n(p.b[1])}"/>`
    if (p.k === 'arc') {
      const sweep = p.from[0] * p.to[1] - p.from[1] * p.to[0] > 0 ? 1 : 0
      return `<path ${SVG_STYLE[p.layer]} stroke-dasharray="0.05 0.04" d="M${n(p.c[0] + p.from[0] * p.r)} ${n(p.c[1] + p.from[1] * p.r)}A${n(p.r)} ${n(p.r)} 0 0 ${sweep} ${n(p.c[0] + p.to[0] * p.r)} ${n(p.c[1] + p.to[1] * p.r)}"/>`
    }
    // CAD angles turn counter-clockwise with y up; on screen, with y down, that is a negative turn
    const rot = p.rot ? ` transform="rotate(${n(-p.rot)} ${n(p.at[0])} ${n(p.at[1])})"` : ''
    return `<text x="${n(p.at[0])}" y="${n(p.at[1])}" font-size="${n(p.h)}" fill="${TEXT_FILL[p.layer]}"${p.layer === 'TITLES' ? ' class="title"' : ''}${p.centred ? ' text-anchor="middle" dominant-baseline="middle"' : ''}${rot}>${xml(p.s)}</text>`
  })
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${n(x0)} ${n(y0)} ${n(w)} ${n(h)}" width="${n(w * 20)}mm" height="${n(h * 20)}mm" font-family="Inter, system-ui, sans-serif" stroke-width="0.02">` +
    `<rect x="${n(x0)}" y="${n(y0)}" width="${n(w)}" height="${n(h)}" fill="#fff"/>${body.join('')}</svg>`
}
