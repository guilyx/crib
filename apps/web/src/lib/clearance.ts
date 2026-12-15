// "Will it fit?": what is wrong with where the furniture stands. Two pieces in the same spot, a
// wardrobe through a wall, a bed in the way of a door. Footprints are rotated rectangles, tested
// with the separating-axis theorem, so a sofa at 30° is judged by its real outline.
import type { Design, DesignItem, HousePlan, Opening, Vec2 } from './types'
import { CATALOG, type CatalogEntry } from './catalog'
import { effectiveLevel } from './structure'

/** `soft` issues are advice (a tight walkway, a door that cannot open fully, a TV too close):
 *  the piece fits, the room just works less well. `value` is the measure, in metres. */
export type Issue = { item: string; kind: 'overlap' | 'wall' | 'door' | 'walkway' | 'front' | 'tv'; other?: string; soft?: true; value?: number }

/** Pieces that go under or over others by design. */
export const FLAT = new Set(['rug', 'rug_round', 'pegboard', 'media_wall'])
/** A chair pushed in under a table is where chairs live. */
export const CHAIRS = new Set(['dining_chair', 'office_chair'])
const TABLES = new Set(['dining_table', 'dining_table_round', 'desk', 'garden_table', 'island'])
/** These live under a desk too. */
const UNDER = new Set(['pc_hung', 'footrest'])
const tucked = (a: string, b: string) => ((CHAIRS.has(a) || UNDER.has(a)) && TABLES.has(b)) || ((CHAIRS.has(b) || UNDER.has(b)) && TABLES.has(a))

/** Height range an entry occupies, from its parts: wall cabinets hang, they don't stand. */
const spans = new Map<string, [number, number]>()
export function span(e: CatalogEntry): [number, number] {
  let s = spans.get(e.id)
  if (!s) {
    let lo = Infinity, hi = -Infinity
    for (const p of e.parts) { lo = Math.min(lo, p.pos[1] - p.size[1] / 2); hi = Math.max(hi, p.pos[1] + p.size[1] / 2) }
    s = Number.isFinite(lo) ? [Math.max(0, lo), hi] : [0, e.size[1]]
    spans.set(e.id, s)
  }
  return s
}

/** Corners of an item's footprint in plan coordinates (x, z). */
export function footprint(it: DesignItem, e: CatalogEntry, shrink = 0): Vec2[] {
  const hw = Math.max(0.01, (e.size[0] * it.scale[0]) / 2 - shrink), hd = Math.max(0.01, (e.size[2] * it.scale[2]) / 2 - shrink)
  // three.js rotation about +Y: local x → (cos, -sin), local z → (sin, cos) in (x, z)
  const c = Math.cos(it.rotationY), s = Math.sin(it.rotationY)
  return ([[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]] as Vec2[]).map(([x, z]) => [it.position[0] + x * c + z * s, it.position[2] - x * s + z * c])
}

/** Openings something walks through. */
export const WALK_THROUGH = new Set<Opening['type']>(['door', 'french', 'garage', 'hatch'])
/** How far into the room, each side, a doorway needs keeping clear: one leaf's width up to 1.1 m,
 *  half for a pair of leaves above that; a garage door rolls up, a passage has no leaf at all. */
export const doorSweep = (o: Opening) => (o.type === 'garage' ? 0.3 : o.type === 'hatch' ? 0.6 : o.width > 1.1 ? o.width / 2 : o.width)

/** Do two convex polygons overlap (touching does not count)? */
export function overlap(a: Vec2[], b: Vec2[]): boolean {
  for (const poly of [a, b]) {
    for (let i = 0; i < poly.length; i++) {
      const p = poly[i], q = poly[(i + 1) % poly.length]
      const nx = q[1] - p[1], nz = p[0] - q[0]
      let aMin = Infinity, aMax = -Infinity, bMin = Infinity, bMax = -Infinity
      for (const v of a) { const d = v[0] * nx + v[1] * nz; aMin = Math.min(aMin, d); aMax = Math.max(aMax, d) }
      for (const v of b) { const d = v[0] * nx + v[1] * nz; bMin = Math.min(bMin, d); bMax = Math.max(bMax, d) }
      const eps = 1e-9 * Math.hypot(nx, nz)
      if (aMax <= bMin + eps || bMax <= aMin + eps) return false
    }
  }
  return true
}

/** A segment thickened into a rectangle: a wall's body, a door's swing zone. */
export function band(from: Vec2, to: Vec2, halfWidth: number): Vec2[] {
  const len = Math.hypot(to[0] - from[0], to[1] - from[1]) || 1
  const nx = (-(to[1] - from[1]) / len) * halfWidth, nz = ((to[0] - from[0]) / len) * halfWidth
  return [[from[0] + nx, from[1] + nz], [to[0] + nx, to[1] + nz], [to[0] - nx, to[1] - nz], [from[0] - nx, from[1] - nz]]
}

/**
 * The heights a piece can rest at where it stands: the floor, and the top of every piece under its
 * centre (a cabinet, a shelf, a desk). Sorted from the floor up.
 */
export function restingHeights(item: DesignItem, items: DesignItem[], floor: number): number[] {
  const at: Vec2 = [item.position[0], item.position[2]]
  const inside = (poly: Vec2[]) => poly.every((p, i) => { const q = poly[(i + 1) % poly.length]; return (q[0] - p[0]) * (at[1] - p[1]) - (q[1] - p[1]) * (at[0] - p[0]) >= 0 })
    || poly.every((p, i) => { const q = poly[(i + 1) % poly.length]; return (q[0] - p[0]) * (at[1] - p[1]) - (q[1] - p[1]) * (at[0] - p[0]) <= 0 })
  const tops = items.filter((o) => o.id !== item.id && o.level === item.level && !o.hidden && CATALOG[o.catalog] && !FLAT.has(o.catalog) && inside(footprint(o, CATALOG[o.catalog])))
    .map((o) => o.position[1] + span(CATALOG[o.catalog])[1] * o.scale[1])
  return [...new Set([floor, ...tops].map((v) => Math.round(v * 1000) / 1000))].sort((a, b) => a - b)
}

/** Every problem with the furniture of one level. Each pair is reported once, on both items. */
export function checkLevel(plan: HousePlan, design: Design, levelId: string): Issue[] {
  const lv = effectiveLevel(plan, design, levelId)
  const items = design.items.filter((i) => i.level === levelId && CATALOG[i.catalog] && !i.hidden)
  // 1 cm of slack: pieces pushed flush against each other or a wall are fine
  const shapes = items.map((it) => ({ it, e: CATALOG[it.catalog], fp: footprint(it, CATALOG[it.catalog], 0.01) }))
  const out: Issue[] = []

  for (let i = 0; i < shapes.length; i++) {
    const a = shapes[i]
    if (FLAT.has(a.it.catalog)) continue
    const [a0, a1] = span(a.e).map((v) => v * a.it.scale[1] + a.it.position[1])
    for (let j = i + 1; j < shapes.length; j++) {
      const b = shapes[j]
      if (FLAT.has(b.it.catalog) || tucked(a.it.catalog, b.it.catalog)) continue
      const [b0, b1] = span(b.e).map((v) => v * b.it.scale[1] + b.it.position[1])
      if (a1 <= b0 || b1 <= a0 || !overlap(a.fp, b.fp)) continue // one above the other, or apart
      out.push({ item: a.it.id, kind: 'overlap', other: b.it.id }, { item: b.it.id, kind: 'overlap', other: a.it.id })
    }
  }

  const doors = lv.openings.filter((o) => WALK_THROUGH.has(o.type))
  for (const s of shapes) {
    if (FLAT.has(s.it.catalog)) continue
    for (const w of lv.walls) {
      // the wall's own openings are holes in it: a piece may stand in a doorway's depth
      if (overlap(s.fp, band(w.from, w.to, w.thickness / 2))) {
        const len = Math.hypot(w.to[0] - w.from[0], w.to[1] - w.from[1])
        const t = ((s.it.position[0] - w.from[0]) * (w.to[0] - w.from[0]) + (s.it.position[2] - w.from[1]) * (w.to[1] - w.from[1])) / (len * len)
        const inGap = lv.openings.some((o) => o.wall === w.id && Math.abs(t * len - o.offset) < o.width / 2 && o.sill > s.e.size[1] * s.it.scale[1])
        if (!inGap) out.push({ item: s.it.id, kind: 'wall', other: w.id })
      }
    }
    for (const o of doors) {
      const w = lv.walls.find((x) => x.id === o.wall)
      if (!w) continue
      const len = Math.hypot(w.to[0] - w.from[0], w.to[1] - w.from[1])
      if (len < 1e-6) continue
      const ux = (w.to[0] - w.from[0]) / len, uz = (w.to[1] - w.from[1]) / len
      const c: Vec2 = [w.from[0] + ux * o.offset, w.from[1] + uz * o.offset]
      // the leaf sweeps into one side or the other: keep both clear
      const zone = band([c[0] - ux * o.width / 2, c[1] - uz * o.width / 2], [c[0] + ux * o.width / 2, c[1] + uz * o.width / 2], doorSweep(o) + w.thickness / 2)
      if (overlap(s.fp, zone)) out.push({ item: s.it.id, kind: 'door', other: o.id })
    }
  }
  return out
}
