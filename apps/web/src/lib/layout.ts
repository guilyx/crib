// Auto-furnishing. Each room type has an ordered recipe; each item in it is placed by a small
// constraint solver: candidate spots are generated (every 5 cm along the free stretches of each
// wall, beside an item already placed, or on a grid for free-standing pieces), scored on soft goals
// (back to a wall, centred, facing the room), and the best one passing the hard constraints wins.
// Hard constraints: inside the room, no overlap (rugs may go under things), door swings kept free,
// nothing tall in front of a window, and a walkway in front of beds, sofas and the kitchen run —
// the walkway is dropped as a last resort. Items that fit nowhere are skipped and reported.
//
// Frames: plan x/y are three.js X/Z. An item's back is its local −Z; rotationY turns its local +Z
// towards (sin r, cos r) — the snap.ts convention, so a sofa placed here sits exactly where
// snapToWall would put it.
import { CATALOG, type Category } from './catalog'
import { doorSweep, WALK_THROUGH } from './clearance'
import { pointInPoly, polyArea } from './geometry'
import { effectiveLevel } from './structure'
import type { Design, DesignItem, HousePlan, Level, Opening, Room, RoomType, Vec2, Wall } from './types'

export type FurnishStyle = 'compact' | 'roomy'
export type NewItem = Omit<DesignItem, 'id' | 'level'>
/** `items` are ready to add (ids and level are the caller's); `skipped` lists, in recipe order, the
 *  catalog ids for which no feasible spot was found (the smallest alternative tried, e.g. 'shower'
 *  when neither bath nor shower fitted), so the UI can say what is missing. */
export interface Furnished { items: NewItem[]; skipped: string[] }
type ItemLike = Pick<DesignItem, 'catalog' | 'position' | 'rotationY' | 'scale'>

const STEP = 0.05 // search resolution along walls
const TOL = 0.02 // traces are not that precise: an item may poke 2 cm past the room polygon
const DOORS: ReadonlySet<string> = WALK_THROUGH

/** A footprint: w × d centred on (x, z), turned by rot, occupying heights y0..y1. */
interface Rect { x: number; z: number; rot: number; w: number; d: number; y0: number; y1: number }
type Kind = 'item' | 'rug' | 'door' | 'doorCore' | 'window' | 'clear'
interface Obs extends Rect { kind: Kind; owner?: string } // owner: whose walkway a 'clear' zone is
interface Dim { id: string; w: number; d: number; y0: number; y1: number; rug: boolean; tall: boolean; sc: readonly number[] }
interface Edge {
  i: number; a: Vec2; u: Vec2; n: Vec2; len: number; depth: number // depth: how far the room reaches in front of it
  free: [number, number][]; door: boolean; win: number; walled: number // free: stretches between doors; win, walled: fractions
  solid: number // longest stretch with neither door nor window
}
interface Cand extends Rect { score: number; edge?: Edge; s?: number }
interface Placed extends Cand { id: string; sc?: readonly number[] }
interface Ctx {
  poly: Vec2[]; ccw: boolean; edges: Edge[]; obs: Obs[]; c: Vec2; area: number; axis: Vec2
  doors: Vec2[]; style?: FurnishStyle; placed: Map<string, Placed>; out: Placed[]
}
interface Step {
  key: string
  ids: string[] // alternatives, preferred first
  at: 'wall' | 'rel' | 'free' | 'run'
  ref?: string // 'rel': the placed item the offsets are relative to
  rel?: (ref: Rect, d: Dim) => [number, number, number][] // 'rel': [dx, dz, drot] in the ref's frame
  score?: (c: Cand, ctx: Ctx) => number // extra soft goal; ≤ -1e6 rules the spot out
  align?: 'center' | 'corner' | 'far' // 'wall': centred on its stretch, tucked in a corner, or far from doors
  target?: (ctx: Ctx) => Vec2 // 'free': where it wants to be
  clear?: number // walkway kept in front, metres
  pad?: [number, number] // 'free': margin kept clear on each side (chairs, car doors), not reserved
  strict?: boolean // the walkway is not optional (corridors)
  essential?: boolean // may assume doors open outwards if nothing else fits (a toilet in a tiny WC)
  with?: Step // must fit together with this one or neither is placed (a desk and its chair)
  scale?: [number, number, number] // a piece resized by the user
  spin?: boolean // 'free': try all four turns, not just the two square to the room
}

// ---- geometry --------------------------------------------------------------------------------
const corners = (r: Rect, shrink = 0): Vec2[] => {
  const c = Math.cos(r.rot), s = Math.sin(r.rot), hw = Math.max(r.w / 2 - shrink, 1e-3), hd = Math.max(r.d / 2 - shrink, 1e-3)
  return [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]].map(([lx, lz]) => [r.x + lx * c + lz * s, r.z - lx * s + lz * c])
}
const half = (r: Rect, ax: number, az: number) =>
  (r.w / 2) * Math.abs(Math.cos(r.rot) * ax - Math.sin(r.rot) * az) + (r.d / 2) * Math.abs(Math.sin(r.rot) * ax + Math.cos(r.rot) * az)

/** Separating-axis test on two turned rectangles; faces touching within 5 mm do not count. */
function overlaps(a: Rect, b: Rect) {
  const dx = b.x - a.x, dz = b.z - a.z
  if (dx * dx + dz * dz > ((a.w + a.d + b.w + b.d) / 2) ** 2) return false
  for (const r of [a, b]) for (let k = 0; k < 2; k++) {
    const ax = k ? Math.sin(r.rot) : Math.cos(r.rot), az = k ? Math.cos(r.rot) : -Math.sin(r.rot)
    if (Math.abs(dx * ax + dz * az) >= half(a, ax, az) + half(b, ax, az) - 0.005) return false
  }
  return true
}
const orient = (a: Vec2, b: Vec2, c: Vec2) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
const crosses = (a: Vec2, b: Vec2, c: Vec2, d: Vec2) => orient(a, b, c) * orient(a, b, d) < 0 && orient(c, d, a) * orient(c, d, b) < 0

/** Inside the polygon, L-shapes included: corners inside and no room edge cutting through. */
function inside(poly: Vec2[], r: Rect) {
  const c = corners(r, TOL)
  if (!c.every((p) => pointInPoly(p, poly))) return false
  for (let i = 0; i < 4; i++) for (let j = 0, k = poly.length - 1; j < poly.length; k = j++) {
    if (crosses(c[i], c[(i + 1) % 4], poly[k], poly[j])) return false
  }
  return true
}
const ahead = (r: Rect, c: number): Rect =>
  ({ x: r.x + (Math.sin(r.rot) * (r.d + c)) / 2, z: r.z + (Math.cos(r.rot) * (r.d + c)) / 2, rot: r.rot, w: r.w, d: c, y0: 0, y1: 3 })

const dims = new Map<string, Dim>()
/** Footprint and height of a catalog item, from its parts: a wall cabinet hangs at 1.5–2.2 m, and a
 *  tap or a lamp pole does not make a piece tall. Slim pieces (plants, lamps) never block windows. */
function dim(id: string, sc: readonly number[] = [1, 1, 1]): Dim {
  const key = `${id}|${sc.join()}`
  let d = dims.get(key)
  if (!d) {
    const e = CATALOG[id]
    let w = 0.5, dd = 0.5, y0 = 0, y1 = 1
    if (e) {
      w = e.size[0]; dd = e.size[2]
      y0 = Math.max(0, Math.min(...e.parts.map((p) => p.pos[1] - p.size[1] / 2)))
      y1 = Math.max(0, ...e.parts.filter((p) => p.kind === 'box' || p.size[0] > 0.03).map((p) => p.pos[1] + p.size[1] / 2)) || e.size[1]
    }
    d = { id, w: w * sc[0], d: dd * sc[2], y0: y0 * sc[1], y1: y1 * sc[1], rug: id.startsWith('rug'), tall: y1 * sc[1] > 1 && Math.max(w, dd) > 0.5, sc }
    dims.set(key, d)
  }
  return d
}

// ---- the room as the solver sees it ----------------------------------------------------------
/** Along-edge coordinate of `p`, a point of wall `w`, if `w` runs along the edge (parallel, within
 *  half its thickness plus 15 cm: polygons follow wall faces, walls are stored by centreline). */
function alongEdge(w: Wall, p: Vec2, a: Vec2, u: Vec2): number | null {
  const wx = w.to[0] - w.from[0], wy = w.to[1] - w.from[1], L = Math.hypot(wx, wy)
  if (L < 1e-6 || Math.abs(u[0] * wy - u[1] * wx) > 0.15 * L) return null
  if (Math.abs(u[0] * (p[1] - a[1]) - u[1] * (p[0] - a[0])) > w.thickness / 2 + 0.15) return null
  return (p[0] - a[0]) * u[0] + (p[1] - a[1]) * u[1]
}
/** A room drawn on the walls' centrelines (the room tool) loses half of each wall to it; one read
 *  off a drawing sits on the faces already. Each edge moves in by the part of a wall inside it. */
function insetByWalls(poly: Vec2[], walls: Wall[]): Vec2[] {
  let sa = 0
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) sa += poly[j][0] * poly[i][1] - poly[i][0] * poly[j][1]
  const lines = poly.map((a, i) => {
    const b = poly[(i + 1) % poly.length], len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
    const u: Vec2 = [(b[0] - a[0]) / len, (b[1] - a[1]) / len], n: Vec2 = sa > 0 ? [-u[1], u[0]] : [u[1], -u[0]]
    let inset = 0
    for (const w of walls) {
      const t0 = alongEdge(w, w.from, a, u)
      if (t0 === null) continue
      const t1 = (w.to[0] - a[0]) * u[0] + (w.to[1] - a[1]) * u[1]
      if (Math.min(len, Math.max(t0, t1)) - Math.max(0, Math.min(t0, t1)) < 0.1) continue // beside the edge, not along it
      inset = Math.max(inset, (w.from[0] - a[0]) * n[0] + (w.from[1] - a[1]) * n[1] + w.thickness / 2)
    }
    inset = Math.min(inset, 0.4)
    return { p: [a[0] + n[0] * inset, a[1] + n[1] * inset] as Vec2, u }
  })
  // each corner where the moved neighbours meet
  return lines.map((l, i) => {
    const q = lines[(i + lines.length - 1) % lines.length], den = q.u[0] * l.u[1] - q.u[1] * l.u[0]
    if (Math.abs(den) < 1e-9) return l.p
    const t = ((l.p[0] - q.p[0]) * l.u[1] - (l.p[1] - q.p[1]) * l.u[0]) / den
    return [q.p[0] + q.u[0] * t, q.p[1] + q.u[1] * t] as Vec2
  })
}
const nearRoom = (poly: Vec2[], m: number) => {
  const xs = poly.map((p) => p[0]), zs = poly.map((p) => p[1])
  const x0 = Math.min(...xs) - m, x1 = Math.max(...xs) + m, z0 = Math.min(...zs) - m, z1 = Math.max(...zs) + m
  return (x: number, z: number) => x > x0 && x < x1 && z > z0 && z < z1
}
const onWall = (w: Wall, t: number): Vec2 => {
  const L = Math.hypot(w.to[0] - w.from[0], w.to[1] - w.from[1]) || 1
  return [w.from[0] + ((w.to[0] - w.from[0]) * t) / L, w.from[1] + ((w.to[1] - w.from[1]) * t) / L]
}

function buildEdges(poly: Vec2[], ccw: boolean, walls: Wall[], openings: Opening[], doorPts: Vec2[]): Edge[] {
  const byId = new Map(walls.map((w) => [w.id, w]))
  return poly.map((a, i) => {
    const b = poly[(i + 1) % poly.length], len = Math.hypot(b[0] - a[0], b[1] - a[1])
    const u: Vec2 = len > 1e-9 ? [(b[0] - a[0]) / len, (b[1] - a[1]) / len] : [1, 0]
    const n: Vec2 = ccw ? [-u[1], u[0]] : [u[1], -u[0]]
    let walled = 0, win = 0
    for (const w of walls) {
      const t0 = alongEdge(w, w.from, a, u)
      if (t0 === null) continue
      const t1 = (w.to[0] - a[0]) * u[0] + (w.to[1] - a[1]) * u[1]
      walled += Math.max(0, Math.min(len, Math.max(t0, t1)) - Math.max(0, Math.min(t0, t1)))
    }
    const spans: [number, number][] = [], glass: [number, number][] = []
    for (const o of openings) {
      const w = byId.get(o.wall), p = w && onWall(w, o.offset), t = w && p ? alongEdge(w, p, a, u) : null
      if (!p || t === null || t < 0.05 - o.width / 2 || t > len + o.width / 2 - 0.05) continue
      const lo = Math.max(0, t - o.width / 2), hi = Math.min(len, t + o.width / 2)
      if (DOORS.has(o.type)) { spans.push([lo, hi]); doorPts.push(p) } else { glass.push([lo, hi]); win += hi - lo }
    }
    const gaps = (cut: [number, number][]) => {
      const out: [number, number][] = []
      let cur = 0
      for (const [lo, hi] of [...cut].sort((p, q) => p[0] - q[0])) { if (lo > cur) out.push([cur, lo]); cur = Math.max(cur, hi) }
      if (len > cur) out.push([cur, len])
      return out
    }
    const free = gaps(spans)
    const depth = Math.max(...poly.map((v) => (v[0] - a[0]) * n[0] + (v[1] - a[1]) * n[1]))
    return {
      i, a, u, n, len, depth, free: free.filter(([lo, hi]) => hi - lo > 0.05), door: spans.length > 0, win: win / (len || 1),
      walled: Math.min(1, walled / (len || 1)), solid: Math.max(0, ...gaps([...spans, ...glass]).map(([lo, hi]) => hi - lo)),
    }
  })
}

/** Keep-out zones of openings near the room. A door keeps a square of its width clear on both
 *  sides (one leaf, so at most 1 m deep for double doors; a garage door goes up, so 30 cm);
 *  'doorCore' is just the threshold, used when a door has to be assumed to open outwards. A window
 *  keeps the 35 cm in front of it clear of anything tall that would cover the glass. */
function zones(poly: Vec2[], walls: Wall[], openings: Opening[]): Obs[] {
  const byId = new Map(walls.map((w) => [w.id, w])), out: Obs[] = [], near = nearRoom(poly, 1.5)
  for (const o of openings) {
    const w = byId.get(o.wall)
    if (!w) continue
    const [x, z] = onWall(w, o.offset), rot = -Math.atan2(w.to[1] - w.from[1], w.to[0] - w.from[0])
    if (!near(x, z)) continue
    if (DOORS.has(o.type)) {
      out.push({ kind: 'door', x, z, rot, w: o.width, d: w.thickness + 2 * doorSweep(o), y0: 0, y1: 3 })
      out.push({ kind: 'doorCore', x, z, rot, w: o.width, d: w.thickness + 0.2, y0: 0, y1: 3 })
    } else out.push({ kind: 'window', x, z, rot, w: o.width, d: w.thickness + 0.7, y0: o.sill, y1: o.sill + o.height })
  }
  return out
}

function blocks(o: Obs, r: Rect, d: Dim, pass: number, mine?: string) {
  switch (o.kind) {
    case 'door': return pass < 2
    case 'doorCore': return pass >= 2
    case 'window': return d.tall && r.y1 > o.y0 && r.y0 < o.y1
    case 'clear': return !d.rug && o.owner !== mine // a desk chair may stand in the desk's own walkway
    case 'rug': return d.rug
    default: return !d.rug && r.y1 > o.y0 && r.y0 < o.y1 // a wall cabinet may hang over a base unit
  }
}

/** Hard constraints. Pass 0 also wants the walkway in front; pass 1 drops it; pass 2 (essentials
 *  only) shrinks door zones to the threshold. */
function fits(ctx: Ctx, r: Rect, d: Dim, pass: number, clear = 0, mine?: string) {
  if (!inside(ctx.poly, r)) return false
  for (const o of ctx.obs) if (blocks(o, r, d, pass, mine) && overlaps(r, o)) return false
  if (!clear || pass > 0) return true
  const z = ahead(r, clear)
  return inside(ctx.poly, z) && !ctx.obs.some((o) => o.kind === 'item' && overlaps(z, o))
}

const wallRect = (e: Edge, s: number, d: Dim): Cand => ({
  x: e.a[0] + e.u[0] * s + (e.n[0] * d.d) / 2, z: e.a[1] + e.u[1] * s + (e.n[1] * d.d) / 2,
  rot: Math.atan2(e.n[0], e.n[1]), w: d.w, d: d.d, y0: d.y0, y1: d.y1, score: 0, edge: e, s,
})
const nearestDoor = (ctx: Ctx, x: number, z: number) => ctx.doors.reduce((m, p) => Math.min(m, Math.hypot(p[0] - x, p[1] - z)), 5)

/** Candidate spots for one item, best first. */
function candidates(ctx: Ctx, st: Step, d: Dim): Cand[] {
  const out: Cand[] = []
  const add = (c: Cand) => {
    c.score += st.score?.(c, ctx) ?? 0
    if (c.score > -1e6) out.push(c)
  }
  if (st.at === 'wall') {
    for (const e of ctx.edges) for (const [s0, s1] of e.free) {
      const lo = s0 + d.w / 2, hi = s1 - d.w / 2, mid = (lo + hi) / 2
      if (hi < lo - TOL) continue
      const ss = [mid, Math.max(lo, hi)]
      for (let s = lo; s < hi; s += STEP) ss.push(s)
      for (const s of ss) {
        const c = wallRect(e, s, d), tx = ctx.c[0] - c.x, tz = ctx.c[1] - c.z
        c.score = e.walled + (0.5 * (tx * e.n[0] + tz * e.n[1])) / (Math.hypot(tx, tz) || 1) // against a real wall, facing the room
        if (st.align === 'corner') c.score -= Math.min(s - d.w / 2, e.len - s - d.w / 2)
        else if (st.align === 'far') c.score += nearestDoor(ctx, c.x, c.z)
        else c.score -= Math.abs(s - mid)
        add(c)
      }
    }
  } else if (st.at === 'rel') {
    const ref = st.ref ? ctx.placed.get(st.ref) : undefined
    if (ref && st.rel) {
      const c = Math.cos(ref.rot), s = Math.sin(ref.rot)
      st.rel(ref, d).forEach(([dx, dz, dr], k) =>
        add({ x: ref.x + dx * c + dz * s, z: ref.z - dx * s + dz * c, rot: ref.rot + dr, w: d.w, d: d.d, y0: d.y0, y1: d.y1, score: -k }))
    }
  } else if (st.at === 'free') {
    // a grid over the room, square to its long axis, the long side of the item along it preferred
    const t = st.target?.(ctx) ?? ctx.c, g = ctx.area > 30 ? 0.2 : 0.1
    const xs = ctx.poly.map((p) => p[0]), zs = ctx.poly.map((p) => p[1]), r0 = Math.atan2(-ctx.axis[1], ctx.axis[0])
    const turns = [[r0, d.w >= d.d ? 0.3 : 0], [r0 + Math.PI / 2, d.w >= d.d ? 0 : 0.3]]
    for (const [rot, bonus] of st.spin ? [...turns, ...turns.map(([r, b]) => [r + Math.PI, b])] : turns) {
      for (let x = Math.min(...xs) + g / 2; x < Math.max(...xs); x += g) for (let z = Math.min(...zs) + g / 2; z < Math.max(...zs); z += g) {
        add({ x, z, rot, w: d.w, d: d.d, y0: d.y0, y1: d.y1, score: bonus - Math.hypot(x - t[0], z - t[1]) })
      }
    }
  }
  return out.sort((p, q) => q.score - p.score)
}

function commit(ctx: Ctx, key: string, d: Dim, c: Cand, clear: number) {
  const p: Placed = { ...c, id: d.id, sc: d.sc }
  ctx.obs.push({ ...c, kind: d.rug ? 'rug' : 'item' })
  if (clear) ctx.obs.push({ ...ahead(c, clear), kind: 'clear', owner: key })
  ctx.placed.set(key, p)
  ctx.out.push(p)
}

/** Places one recipe step; every alternative is tried with the walkway before any without. */
function solve(ctx: Ctx, st: Step): boolean {
  const options = st.ids.map((id) => { const d = dim(id, st.scale); return { d, cands: candidates(ctx, st, d) } })
  const passes = st.essential ? 3 : st.strict || !st.clear ? 1 : 2
  for (let pass = 0; pass < passes; pass++) for (const { d, cands } of options) {
    for (const c of cands) {
      const chk = st.pad ? { ...c, w: c.w + 2 * st.pad[0], d: c.d + 2 * st.pad[1] } : c
      if (!fits(ctx, chk, d, pass, st.clear, st.ref)) continue
      const n = ctx.obs.length, m = ctx.out.length
      commit(ctx, st.key, d, c, pass ? 0 : st.clear ?? 0)
      if (!st.with || solve(ctx, st.with)) return true
      ctx.obs.length = n; ctx.out.length = m; ctx.placed.delete(st.key) // its companion did not fit: next spot
    }
  }
  return false
}

// ---- kitchen run -----------------------------------------------------------------------------
const RUN = ['fridge', 'kitchen_base', 'sink_unit', 'kitchen_base', 'stove', 'kitchen_base', 'kitchen_base']
const CORE = ['fridge', 'sink_unit', 'stove']

/** Lays the run from one end of edge `e0`, module after module with no gaps. A fridge that cannot
 *  stand at the start (a window) moves to the end. If the wall runs out before the essentials are
 *  in, the run turns the corner onto the next wall. Nothing is committed: returns the modules. */
function layRun(ctx: Ctx, e0: Edge, dir: number, seq: string[], pass: number): Placed[] {
  const mods: Placed[] = [], n0 = ctx.obs.length, E = ctx.edges.length
  let e = e0, seg: [number, number] | undefined = dir > 0 ? e.free[0] : e.free[e.free.length - 1], cur = 0
  let fridge: Dim | undefined
  const at = (d: Dim) => ({ ...wallRect(e, dir > 0 ? (seg?.[0] ?? 0) + cur + d.w / 2 : (seg?.[1] ?? 0) - cur - d.w / 2, d), id: d.id })
  for (let k = 0; k < seq.length && seg; k++) {
    const d = dim(seq[k])
    if (cur + d.w > seg[1] - seg[0] + TOL) {
      const corner = dir > 0 ? seg[1] > e.len - 0.01 : seg[0] < 0.01
      const next = ctx.edges[(e.i + dir + E) % E], [p, q] = dir > 0 ? [e, next] : [next, e]
      const convex = (p.u[0] * q.u[1] - p.u[1] * q.u[0] > 0) === ctx.ccw
      if (e !== e0 || !corner || !convex || !seq.slice(k).some((id) => CORE.includes(id))) break
      const back = Math.max(0.6, ...mods.map((m) => m.d)) // the first leg's depth is taken up on the second
      seg = dir > 0
        ? next.free.filter(([lo, hi]) => lo <= back + 0.01 && hi > back).map(([, hi]): [number, number] => [back, hi])[0]
        : next.free.filter(([lo, hi]) => hi >= next.len - back - 0.01 && lo < next.len - back).map(([lo]): [number, number] => [lo, next.len - back])[0]
      e = next
      cur = 0
      if (!seg || d.w > seg[1] - seg[0] + TOL) break
    }
    const m = at(d)
    if (fits(ctx, m, d, pass, 0.6)) { mods.push(m); ctx.obs.push({ ...m, kind: 'item' }); cur += d.w }
    else if (d.id === 'fridge') fridge = d
    else break
  }
  if (fridge && seg && cur + fridge.w <= seg[1] - seg[0] + TOL) {
    const m = at(fridge)
    if (fits(ctx, m, fridge, pass, 0.6)) mods.push(m)
  }
  ctx.obs.length = n0
  return mods
}

/** Kitchen: the best run over every wall and both directions, then wall cabinets above it wherever
 *  no window is in the way. Returns the essentials it could not place. */
function placeRun(ctx: Ctx): string[] {
  const seq = ctx.style === 'compact' ? RUN.slice(0, 5) : RUN
  let best: { score: number; mods: Placed[]; pass: number } | undefined
  for (let pass = 0; pass < 2 && !(best && CORE.every((id) => best?.mods.some((m) => m.id === id))); pass++) {
    for (const e of ctx.edges) for (const dir of [1, -1]) {
      const mods = layRun(ctx, e, dir, seq, pass)
      const legs = new Set(mods.map((m) => m.edge)).size
      const score = 10 * CORE.filter((id) => mods.some((m) => m.id === id)).length + mods.length - 3 * (legs - 1) - 5 * pass +
        (e.door ? 0 : 2) + e.walled + 0.01 * e.len // the longest wall without a door
      if (mods.length && (!best || score > best.score)) best = { score, mods, pass }
    }
  }
  const kw = dim('kitchen_wall')
  best?.mods.forEach((m, k) => commit(ctx, `run${k}`, dim(m.id), m, best?.pass ? 0 : 0.6))
  for (const m of best?.mods ?? []) {
    if (m.id === 'fridge' || !m.edge || m.s === undefined) continue
    const c = wallRect(m.edge, m.s, kw)
    if (fits(ctx, c, kw, 0)) commit(ctx, `wall${m.s}`, kw, c, 0)
  }
  return CORE.filter((id) => !best?.mods.some((m) => m.id === id))
}

// ---- recipes ---------------------------------------------------------------------------------
const beside = (gap: number) => (b: Rect, d: Dim): [number, number, number][] =>
  [1, -1].map((k) => [k * (b.w / 2 + d.w / 2 + gap), -b.d / 2 + d.d / 2, 0]) // backs in line
const chairs = (key: string, n: 2 | 4): Step[] =>
  (n === 2 ? [[0, 1], [0, -1]] : [[-0.45, 1], [0.45, 1], [-0.45, -1], [0.45, -1]]).map(([dx, k], i) => ({
    key: `${key}_chair${i}`, ids: ['dining_chair'], at: 'rel', ref: key,
    rel: (t, d) => [[dx, k * (t.d / 2 + d.d / 2 + 0.05), k > 0 ? Math.PI : 0]], // facing the table
  }))

function recipe(type: RoomType, ctx: Ctx): Step[] {
  const A = ctx.area, compact = ctx.style === 'compact', roomy = ctx.style === 'roomy'
  switch (type) {
    case 'bedroom': return [
      // headboard on the longest wall without a door, not one that is mostly window
      { key: 'bed', ids: A >= 10 ? (roomy && A >= 14 ? ['bed_queen', 'bed_double', 'bed_single'] : ['bed_double', 'bed_single']) : ['bed_single'],
        at: 'wall', clear: 0.6, score: (c) => (c.edge ? 2 * c.edge.len - (c.edge.door ? 20 : 0) - 10 * c.edge.win : 0) },
      { key: 'ns1', ids: ['nightstand'], at: 'rel', ref: 'bed', rel: beside(0.03) },
      { key: 'ns2', ids: ['nightstand'], at: 'rel', ref: 'bed', rel: beside(0.03) },
      { key: 'wardrobe', ids: roomy ? ['wardrobe_3', 'wardrobe_2'] : ['wardrobe_2'], at: 'wall', align: 'corner', clear: 0.6,
        score: (c, x) => (c.edge === x.placed.get('bed')?.edge ? -3 : 0) },
      ...(A >= 12 && !compact ? [
        { key: 'desk', ids: ['desk'], at: 'wall', score: (c) => 2 * (c.edge?.win ?? 0), // by a window for the light
          with: { key: 'office_chair', ids: ['office_chair'], at: 'rel', ref: 'desk', rel: (t, d) => [[0, t.d / 2 + d.d / 2 + 0.02, Math.PI]] } },
      ] satisfies Step[] : []),
    ]
    case 'living': return [
      // its walkway holds the coffee table: items placed relative to the sofa may stand in it
      { key: 'sofa', ids: (A >= 16 || roomy) && !compact ? ['sofa_3', 'sofa_2'] : ['sofa_2'], at: 'wall', clear: 0.6,
        // a long wall with room to face, opposite a solid stretch for the screen; a window wall is fine
        score: (c, x) => {
          const e = c.edge
          if (!e) return 0
          const tvWall = x.edges.some((f) => f.n[0] * e.n[0] + f.n[1] * e.n[1] < -0.7 && f.solid >= 1.7)
          return 0.5 * e.len + 0.5 * Math.min(e.depth, 4) - (e.door ? 3 : 0) + e.win + (tvWall ? 4 : 0)
        } },
      { key: 'tv', ids: ['tv_unit'], at: 'wall', score: (c, x) => {
        const s = x.placed.get('sofa')
        if (!s) return 0
        const fx = Math.sin(s.rot), fz = Math.cos(s.rot), dx = c.x - s.x, dz = c.z - s.z
        if (fx * Math.sin(c.rot) + fz * Math.cos(c.rot) > -0.7) return -1e9 // only the wall the sofa faces
        return -2 * Math.abs(dx * fz - dz * fx) - (dx * fx + dz * fz < 2 ? 4 : 0)
      } },
      { key: 'table', ids: ['coffee_table'], at: 'rel', ref: 'sofa', rel: (s, d) => [0.45, 0.4, 0.5, 0.55].map((g) => [0, s.d / 2 + g + d.d / 2, 0]) },
      ...(compact ? [] : [{ key: 'armchair', ids: ['armchair'], at: 'rel', ref: 'sofa', // at the sofa's end, turned to the coffee table
        rel: (s, d) => [1, -1].map((k): [number, number, number] => [k * (s.w / 2 + 0.3 + d.d / 2), s.d / 2 + 0.725, (-k * Math.PI) / 2]) }] satisfies Step[]),
      ...(A >= 25 ? [{ key: 'dining', ids: ['dining_table'], at: 'free', pad: [0.1, 0.6], target: (x) => {
        const s = x.placed.get('table') ?? x.placed.get('sofa') // the other half of the room
        return s ? [2 * x.c[0] - s.x, 2 * x.c[1] - s.z] : x.c
      } } satisfies Step, ...chairs('dining', 4)] : []),
      ...(compact ? [] : [{ key: 'rug', ids: ['rug', 'rug_round'], at: 'rel', ref: 'table', rel: () => [[0, 0, Math.PI / 2]] }] satisfies Step[]),
      { key: 'lamp', ids: ['floor_lamp'], at: 'rel', ref: 'sofa', rel: beside(0.05) },
      ...(compact ? [] : [{ key: 'plant', ids: ['plant'], at: 'wall', align: 'corner', score: (c, x) => 0.3 * nearestDoor(x, c.x, c.z) }] satisfies Step[]),
    ]
    case 'kitchen': return [
      { key: 'run', ids: [], at: 'run' },
      { key: 'dtable', ids: ['dining_table_round'], at: 'free', pad: [0.1, 0.6] },
      ...chairs('dtable', 2),
    ]
    case 'bathroom': return [
      // a bath along a short wall if one is long enough, else a shower, in a corner
      { key: 'bath', ids: A >= 3.5 && !compact ? ['bathtub', 'shower'] : ['shower'], at: 'wall', align: 'corner', clear: 0.5, score: (c) => -0.5 * (c.edge?.len ?? 0) },
      { key: 'toilet', ids: ['toilet'], at: 'wall', align: 'far', clear: 0.5, essential: true },
      { key: 'vanity', ids: ['vanity'], at: 'wall', clear: 0.5 },
      { key: 'rad', ids: ['towel_rad'], at: 'wall' },
    ]
    case 'wc': return [{ key: 'toilet', ids: ['toilet'], at: 'wall', align: 'far', clear: 0.5, essential: true }]
    case 'laundry': return [
      { key: 'washer', ids: ['washer'], at: 'wall', align: 'corner', clear: 0.6 },
      { key: 'shelf', ids: ['shelving'], at: 'wall', align: 'corner' },
    ]
    case 'storage': return [
      { key: 'shelf1', ids: ['shelving'], at: 'wall', align: 'corner' },
      { key: 'shelf2', ids: ['shelving'], at: 'wall', align: 'corner' },
    ]
    case 'corridor': return compact ? [] : [{ key: 'shelf', ids: ['bookshelf'], at: 'wall', clear: 0.9, strict: true }]
    case 'garage': return [
      { key: 'car', ids: ['car'], at: 'free', pad: [0.5, 0.2] },
      { key: 'shelf', ids: ['shelving'], at: 'wall', align: 'corner' },
    ]
    case 'outdoor': return [
      { key: 'table', ids: ['garden_table'], at: 'free', pad: [0.1, 0.5] },
      { key: 'planter', ids: ['planter'], at: 'wall', align: 'corner' },
    ]
    default: return [] // stairs
  }
}

// ---- entry points ----------------------------------------------------------------------------
const r3 = (v: number) => Math.round(v * 1000) / 1000 || 0 // no -0 in saved designs

type LevelLike = { walls: Wall[]; openings: Opening[]; elevation: number }

/** The solver's view of one room: its usable outline, walls, doors, windows and what stands there. */
function context(room: Room, level: LevelLike, existing: readonly ItemLike[], style?: FurnishStyle): Ctx | null {
  // traced outlines often have extra points along a straight wall: drop them so a wall is one edge
  const pts = room.polygon.filter((p, i, ps) => { const q = ps[(i + ps.length - 1) % ps.length]; return Math.hypot(p[0] - q[0], p[1] - q[1]) > 1e-3 })
  let poly = pts.filter((p, i) => {
    const a = pts[(i + pts.length - 1) % pts.length], b = pts[(i + 1) % pts.length]
    return Math.abs(orient(a, p, b)) > 1e-3 * Math.hypot(b[0] - a[0], b[1] - a[1])
  })
  if (poly.length < 3 || polyArea(poly) < 0.1) return null
  poly = insetByWalls(poly, level.walls)
  let sa = 0, cx = 0, cz = 0
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const f = poly[j][0] * poly[i][1] - poly[i][0] * poly[j][1]
    sa += f; cx += (poly[j][0] + poly[i][0]) * f; cz += (poly[j][1] + poly[i][1]) * f
  }
  const doors: Vec2[] = [], ccw = sa > 0, edges = buildEdges(poly, ccw, level.walls, level.openings, doors)
  // long axis: the longest edge's direction, or its normal if the room is deeper than wide
  const le = edges.reduce((p, q) => (q.len > p.len ? q : p))
  const extent = (ax: Vec2) => { const ps = poly.map((v) => v[0] * ax[0] + v[1] * ax[1]); return Math.max(...ps) - Math.min(...ps) }
  const near = nearRoom(poly, 3), obs = zones(poly, level.walls, level.openings)
  for (const it of existing) {
    if (!near(it.position[0], it.position[2])) continue
    const d = dim(it.catalog, it.scale)
    obs.push({ kind: d.rug ? 'rug' : 'item', x: it.position[0], z: it.position[2], rot: it.rotationY, w: d.w, d: d.d, y0: d.y0, y1: d.y1 })
  }
  return {
    poly, ccw, edges, obs, doors, style, placed: new Map(), out: [], area: Math.abs(sa) / 2,
    c: [cx / (3 * sa), cz / (3 * sa)], axis: extent(le.u) >= extent(le.n) ? le.u : le.n,
  }
}

const toItem = (p: Placed, elevation: number): NewItem => ({
  catalog: p.id, position: [r3(p.x), elevation, r3(p.z)],
  rotationY: Math.round(Math.atan2(Math.sin(p.rot), Math.cos(p.rot)) * 1e4) / 1e4 || 0, scale: [...(p.sc ?? [1, 1, 1])] as [number, number, number],
})

/** Furnishes one room from its type's recipe. `existing` are the items already on the level (the
 *  caller filters by level); they are obstacles. Deterministic: same input, same output. */
export function furnishRoom(room: Room, level: LevelLike, existing: readonly ItemLike[], opts: { style?: FurnishStyle } = {}): Furnished {
  const ctx = context(room, level, existing, opts.style)
  if (!ctx) return { items: [], skipped: [] }
  const skipped: string[] = []
  for (const st of recipe(room.type, ctx)) {
    if (st.at === 'run') skipped.push(...placeRun(ctx))
    else if (!solve(ctx, st)) skipped.push(st.ids[st.ids.length - 1])
  }
  return { items: ctx.out.map((p) => toItem(p, level.elevation)), skipped }
}

/** Pieces that stand in the room rather than against a wall. */
const FREE = /table|^rug|chair|stool|pouf|island|^car$|^plant/

/** One piece, where it fits best: back to a wall, or free-standing for tables, rugs and seats; turned
 *  towards the nearest window or door if asked. Null when it fits nowhere. */
export function placeOne(
  room: Room, level: LevelLike, existing: readonly ItemLike[], id: string,
  opts: { scale?: [number, number, number]; face?: 'window' | 'door' } = {},
): NewItem | null {
  const ctx = context(room, level, existing)
  if (!ctx) return null
  const goals = opts.face === 'door' ? ctx.doors : opts.face === 'window' ? ctx.obs.filter((o) => o.kind === 'window').map((o): Vec2 => [o.x, o.z]) : []
  const facing = (c: Cand) => {
    if (!goals.length) return 0
    const [gx, gz] = goals.reduce((a, b) => (Math.hypot(b[0] - c.x, b[1] - c.z) < Math.hypot(a[0] - c.x, a[1] - c.z) ? b : a))
    const dx = gx - c.x, dz = gz - c.z
    return (4 * (Math.sin(c.rot) * dx + Math.cos(c.rot) * dz)) / (Math.hypot(dx, dz) || 1)
  }
  const free = FREE.test(id) || !CATALOG[id]
  return solve(ctx, { key: id, ids: [id], at: free ? 'free' : 'wall', clear: free ? 0 : 0.6, scale: opts.scale, spin: free, score: facing })
    ? toItem(ctx.out[0], level.elevation) : null
}

/** Furnishes every room of a level that has no item in it yet. Room types come from `roomTypes`
 *  (e.g. guessRoomTypes output) or the rooms themselves. Pass the effective walls and openings
 *  (structure.ts) if the design has structural edits. `skipped` is keyed by room id. */
export function furnishLevel(
  level: Pick<Level, 'id' | 'elevation' | 'rooms' | 'walls' | 'openings'>, existing: readonly DesignItem[],
  roomTypes?: Record<string, RoomType | { type: RoomType }>, opts: { style?: FurnishStyle } = {},
): { items: Omit<DesignItem, 'id'>[]; skipped: Record<string, string[]> } {
  const had = existing.filter((i) => i.level === level.id)
  const obstacles: ItemLike[] = [...had], items: Omit<DesignItem, 'id'>[] = [], skipped: Record<string, string[]> = {}
  for (const room of level.rooms) {
    if (room.polygon.length < 3 || had.some((i) => pointInPoly([i.position[0], i.position[2]], room.polygon))) continue
    const t = roomTypes?.[room.id]
    const r = furnishRoom({ ...room, type: t === undefined ? room.type : typeof t === 'string' ? t : t.type }, level, obstacles, opts)
    obstacles.push(...r.items) // neighbours' polygons can overlap by a few centimetres
    items.push(...r.items.map((i) => ({ ...i, level: level.id })))
    if (r.skipped.length) skipped[room.id] = r.skipped
  }
  return { items, skipped }
}

/** Where a piece of each category usually goes, when no room is named. */
export const ROOM_FOR: Partial<Record<Category, RoomType>> = {
  'Chambre': 'bedroom', 'Salon': 'living', 'Salle à manger': 'living', 'Cuisine': 'kitchen', 'Salle de bain': 'bathroom', 'Bureau': 'bedroom', 'Extérieur': 'outdoor',
}

/** A level as it stands with the user's structural edits (walls knocked through, windows cut). */
const asBuilt = (plan: HousePlan, design: Design, level: Level): Level => {
  const eff = effectiveLevel(plan, design, level.id)
  return { ...level, walls: eff.walls, openings: eff.openings }
}

/** Up to `qty` (12 at most) of one piece in a room: the one asked for, else the biggest of the kind
 *  the piece belongs in. Fewer when the room runs out of space; none when there is no room. */
export function placeIn(
  plan: HousePlan, design: Design, levelId: string, id: string,
  opts: { roomId?: string; qty?: number; width?: number; face?: 'window' | 'door' } = {},
): Omit<DesignItem, 'id'>[] {
  const level = plan.levels.find((l) => l.id === levelId), e = CATALOG[id]
  if (!level || !e) return []
  const want = ROOM_FOR[e.category], area = (r: Room) => polyArea(r.polygon)
  const room = opts.roomId ? level.rooms.find((r) => r.id === opts.roomId)
    : [...level.rooms].filter((r) => r.type !== 'outdoor' || want === 'outdoor').sort((a, b) => Number(b.type === want) - Number(a.type === want) || area(b) - area(a))[0]
  if (!room) return []
  const lv = asBuilt(plan, design, level), here = design.items.filter((i) => i.level === levelId), out: Omit<DesignItem, 'id'>[] = []
  const scale: [number, number, number] = [opts.width ? Math.round((opts.width / e.size[0]) * 1000) / 1000 : 1, 1, 1]
  for (let k = 0; k < Math.min(opts.qty ?? 1, 12); k++) {
    const it = placeOne(room, lv, [...here, ...out], id, { scale, face: opts.face })
    if (!it) break
    out.push({ ...it, level: levelId })
  }
  return out
}

/** One room furnished around what it already holds, or, with no room, every room of the level
 *  where nothing stands yet. */
export function furnishIn(plan: HousePlan, design: Design, levelId: string, roomId?: string): { items: Omit<DesignItem, 'id'>[]; skipped: string[] } {
  const level = plan.levels.find((l) => l.id === levelId), room = level?.rooms.find((r) => r.id === roomId)
  if (!level || (roomId && !room)) return { items: [], skipped: [] }
  const lv = asBuilt(plan, design, level)
  if (!room) { const r = furnishLevel(lv, design.items); return { items: r.items, skipped: Object.values(r.skipped).flat() } }
  const r = furnishRoom(room, lv, design.items.filter((i) => i.level === levelId))
  return { items: r.items.map((i) => ({ ...i, level: levelId })), skipped: r.skipped }
}
