// Placement helpers: furniture wants to sit against a wall, and a hand-placed item that is 3 cm
// off the plaster looks wrong immediately. This snaps a dropped item to the nearest wall face and
// turns its back to it.
import type { Vec2, Wall } from './types'
import { CATALOG } from './catalog'

export interface Snap { position: Vec2; rotationY: number; wall: string }

/** Catalog entries that belong in the middle of a room rather than against a wall. */
const FREESTANDING = new Set(['rug', 'rug_round', 'island', 'garden_table', 'car', 'coffee_table'])

export function snaps(catalogId: string) {
  const e = CATALOG[catalogId]
  if (!e || FREESTANDING.has(catalogId)) return false
  if (e.category === 'Déco' || e.category === 'Extérieur') return false
  return e.size[1] >= 0.45 // tall enough that being against a wall is the norm
}

/**
 * Nearest wall face to (x, z), within `maxDist`. Returns the position pushed off the face by half
 * the item's depth and the rotation that turns the item's back (its −Z side) to the wall.
 */
export function snapToWall(walls: Wall[], x: number, z: number, depth: number, maxDist = 1.0): Snap | null {
  let best: { d: number; snap: Snap } | null = null
  for (const w of walls) {
    const dx = w.to[0] - w.from[0], dz = w.to[1] - w.from[1]
    const len2 = dx * dx + dz * dz
    if (len2 < 1e-6) continue
    const t = Math.max(0, Math.min(1, ((x - w.from[0]) * dx + (z - w.from[1]) * dz) / len2))
    const px = w.from[0] + dx * t, pz = w.from[1] + dz * t
    const d = Math.hypot(x - px, z - pz)
    if (d > maxDist || (best && d >= best.d)) continue
    // unit normal, flipped to point at the side the item was dropped on
    const l = Math.sqrt(len2)
    let nx = -dz / l, nz = dx / l
    if ((x - px) * nx + (z - pz) * nz < 0) { nx = -nx; nz = -nz }
    const off = w.thickness / 2 + depth / 2
    best = {
      d,
      snap: {
        position: [px + nx * off, pz + nz * off],
        // item local +Z must point into the room, i.e. along the normal
        rotationY: Math.atan2(nx, nz),
        wall: w.id,
      },
    }
  }
  return best?.snap ?? null
}
