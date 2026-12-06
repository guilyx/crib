// Moving several pieces of furniture as one: nudging, turning about their common centre, lining
// them up. Each function returns the changes to make, keyed by item id, for one undo step.
import type { DesignItem, Vec2 } from './types'
import { CATALOG } from './catalog'
import { footprint } from './clearance'

export type Patches = Record<string, Partial<DesignItem>>

export function nudge(items: DesignItem[], dx: number, dz: number): Patches {
  const r = (v: number) => Math.round(v * 1000) / 1000
  return Object.fromEntries(items.map((it) => [it.id, { position: [r(it.position[0] + dx), it.position[1], r(it.position[2] + dz)] }]))
}

/** Axis-aligned bounds of an item's rotated footprint. */
export function bounds(it: DesignItem): { min: Vec2; max: Vec2 } {
  const e = CATALOG[it.catalog]
  const pts = e ? footprint(it, e) : [[it.position[0], it.position[2]] as Vec2]
  const xs = pts.map((p) => p[0]), zs = pts.map((p) => p[1])
  return { min: [Math.min(...xs), Math.min(...zs)], max: [Math.max(...xs), Math.max(...zs)] }
}

/** Turn the group about the centre of its bounds: positions swing round, each piece turns too. */
export function rotateGroup(items: DesignItem[], angle: number): Patches {
  if (!items.length) return {}
  const b = items.map(bounds)
  const cx = (Math.min(...b.map((x) => x.min[0])) + Math.max(...b.map((x) => x.max[0]))) / 2
  const cz = (Math.min(...b.map((x) => x.min[1])) + Math.max(...b.map((x) => x.max[1]))) / 2
  const c = Math.cos(angle), s = Math.sin(angle)
  const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a))
  const r = (v: number) => Math.round(v * 1000) / 1000
  return Object.fromEntries(items.map((it) => {
    // the three.js turn about +Y, the same one the item's own rotationY applies
    const x = it.position[0] - cx, z = it.position[2] - cz
    return [it.id, { position: [r(cx + x * c + z * s), it.position[1], r(cz - x * s + z * c)], rotationY: wrap(it.rotationY + angle) }]
  }))
}

export type Edge = 'start' | 'center' | 'end'

/** Line the pieces up on one axis (0 = x, 1 = z): left edges, centres or right edges together. */
export function align(items: DesignItem[], axis: 0 | 1, edge: Edge): Patches {
  if (items.length < 2) return {}
  const b = items.map(bounds)
  const lo = Math.min(...b.map((x) => x.min[axis])), hi = Math.max(...b.map((x) => x.max[axis]))
  const r = (v: number) => Math.round(v * 1000) / 1000
  return Object.fromEntries(items.map((it, i) => {
    const d = edge === 'start' ? lo - b[i].min[axis] : edge === 'end' ? hi - b[i].max[axis] : (lo + hi) / 2 - (b[i].min[axis] + b[i].max[axis]) / 2
    const p = [...it.position] as [number, number, number]
    p[axis === 0 ? 0 : 2] = r(p[axis === 0 ? 0 : 2] + d)
    return [it.id, { position: p }]
  }))
}

/** Same gaps between neighbours along an axis, the outer two staying where they are. */
export function distribute(items: DesignItem[], axis: 0 | 1): Patches {
  if (items.length < 3) return {}
  const rows = items.map((it) => ({ it, b: bounds(it) })).sort((a, b) => a.b.min[axis] - b.b.min[axis])
  const span = rows[rows.length - 1].b.max[axis] - rows[0].b.min[axis]
  const used = rows.reduce((a, x) => a + x.b.max[axis] - x.b.min[axis], 0)
  const gap = (span - used) / (rows.length - 1)
  const r = (v: number) => Math.round(v * 1000) / 1000
  let at = rows[0].b.min[axis]
  return Object.fromEntries(rows.map(({ it, b }) => {
    const p = [...it.position] as [number, number, number]
    p[axis === 0 ? 0 : 2] = r(p[axis === 0 ? 0 : 2] + at - b.min[axis])
    at += b.max[axis] - b.min[axis] + gap
    return [it.id, { position: p }]
  }))
}

/** Furniture whose centre lies in the rectangle between two corners (box selection). */
export function within(items: DesignItem[], a: Vec2, b: Vec2): string[] {
  const x0 = Math.min(a[0], b[0]), x1 = Math.max(a[0], b[0]), z0 = Math.min(a[1], b[1]), z1 = Math.max(a[1], b[1])
  return items.filter((it) => it.position[0] >= x0 && it.position[0] <= x1 && it.position[2] >= z0 && it.position[2] <= z1).map((it) => it.id)
}
