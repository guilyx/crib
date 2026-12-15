// "Does the room work?": advice on top of "will it fit?" (clearance.ts). A walkway too tight to
// walk, a wardrobe whose doors cannot open, a TV too close to the sofa. Nothing here is a clash:
// the furniture fits, so these are `soft` issues.
import type { Design, DesignItem, HousePlan, Vec2 } from './types'
import { CATALOG } from './catalog'
import { effectiveLevel } from './structure'
import { pointInPoly } from './geometry'
import { CHAIRS, FLAT, WALK_THROUGH, band, footprint, overlap, span, type Issue } from './clearance'

/** Narrower than this between two doors and you turn sideways; 75 cm and up is comfortable. */
export const WALKWAY_MIN = 0.6
/** What a hinged door, a drawer or an appliance door needs in front of it. */
const FRONT = 0.5
const OPENS = new Set(['closet_fitted', 'shoe_tilt_3', 'shoe_tilt_4', 'wardrobe_2', 'wardrobe_3', 'dresser', 'sideboard', 'vitrine', 'shoe_cabinet', 'kitchen_base', 'kitchen_base_120',
  'fridge', 'dishwasher', 'oven_tower', 'stove', 'washer', 'dryer'])
/** Seats you move out of the way without thinking: they do not narrow a walkway. */
const MOVABLE = new Set([...CHAIRS, 'pouf', 'bar_stool'])
const SEATS = new Set(['sofa_2', 'sofa_3', 'sofa_corner', 'armchair', 'sofa_l_left', 'sofa_l_right', 'sofa_l_left_bed', 'sofa_l_right_bed'])
const CELL = 0.1
/** Screen diagonals, in inches. */
const TVS: Record<string, number> = { tv_unit: 55, tv_wall: 55, tv_wall_75: 75 }

type Shape = { it: DesignItem; fp: Vec2[] }

/**
 * The widest way through a room from `from` to each of `to`, on a 10 cm grid. Free floor is the
 * room minus what stands on it; each cell knows how far the nearest obstacle is (a chamfer
 * distance), and the widest path is the one whose tightest cell is widest.
 */
function widest(polygon: Vec2[], blockers: Shape[], from: Vec2, to: Vec2[]): number[] {
  const xs = polygon.map((p) => p[0]), zs = polygon.map((p) => p[1])
  const x0 = Math.min(...xs), z0 = Math.min(...zs)
  const nx = Math.ceil((Math.max(...xs) - x0) / CELL), nz = Math.ceil((Math.max(...zs) - z0) / CELL)
  if (nx * nz > 40000 || nx < 2 || nz < 2) return to.map(() => Infinity) // not a room to pace out
  const dist = new Float32Array(nx * nz)
  for (let k = 0; k < nx * nz; k++) {
    const p: Vec2 = [x0 + ((k % nx) + 0.5) * CELL, z0 + (((k / nx) | 0) + 0.5) * CELL]
    dist[k] = pointInPoly(p, polygon) && !blockers.some((b) => pointInPoly(p, b.fp)) ? 1e6 : 0
  }
  const pass = (fw: boolean) => {
    for (let a = 0; a < nx * nz; a++) {
      const k = fw ? a : nx * nz - 1 - a, ix = k % nx, iz = (k / nx) | 0
      for (const [dx, dz, c] of fw ? [[-1, 0, 3], [0, -1, 3], [-1, -1, 4], [1, -1, 4]] : [[1, 0, 3], [0, 1, 3], [1, 1, 4], [-1, 1, 4]]) {
        const x = ix + dx, z = iz + dz
        // the edge of the grid is the edge of the room
        dist[k] = Math.min(dist[k], x < 0 || z < 0 || x >= nx || z >= nz ? c : dist[z * nx + x] + c)
      }
    }
  }
  pass(true); pass(false)
  const width = (k: number) => (dist[k] / 3) * CELL * 2 - CELL // the cell's own half either side is not clearance
  const cell = (p: Vec2) => Math.min(nz - 1, Math.max(0, Math.floor((p[1] - z0) / CELL))) * nx + Math.min(nx - 1, Math.max(0, Math.floor((p[0] - x0) / CELL)))
  const ka = cell(from)
  return to.map((target) => {
    const kb = cell(target)
    // is there a way from a to b that never gets narrower than t?
    const ok = (t: number) => {
      const seen = new Uint8Array(nx * nz), q = [ka]
      seen[ka] = 1
      while (q.length) {
        const k = q.pop()!
        if (k === kb) return true
        const ix = k % nx, iz = (k / nx) | 0
        for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const x = ix + dx, z = iz + dz
          if (x < 0 || z < 0 || x >= nx || z >= nz) continue
          const n = z * nx + x
          // the cell you arrive on sits against the door's wall: it counts as open
          if (!seen[n] && (width(n) >= t || n === kb)) { seen[n] = 1; q.push(n) }
        }
      }
      return false
    }
    if (!ok(1e-3)) return 0
    let lo = 0, hi = 1.6
    for (let i = 0; i < 6; i++) { const m = (lo + hi) / 2; if (ok(m)) lo = m; else hi = m }
    return lo
  })
}

/** Advice for one level. */
export function adviseLevel(plan: HousePlan, design: Design, levelId: string): Issue[] {
  const level = plan.levels.find((l) => l.id === levelId)
  if (!level) return []
  const lv = effectiveLevel(plan, design, levelId)
  const shapes: Shape[] = design.items.filter((i) => i.level === levelId && CATALOG[i.catalog] && !i.hidden && !FLAT.has(i.catalog))
    .map((it) => ({ it, fp: footprint(it, CATALOG[it.catalog]) }))
  const roomOf = (it: DesignItem) => level.rooms.find((r) => pointInPoly([it.position[0], it.position[2]], r.polygon))
  const out: Issue[] = []

  // 1. walkways: from a room's first door to its other doors, or to its open middle
  for (const room of level.rooms) {
    if (room.type === 'outdoor' || room.type === 'garage') continue
    const doors: Vec2[] = []
    for (const o of lv.openings) {
      // a glazed door gives onto a balcony: nobody crosses the room to it a hundred times a day
      const w = WALK_THROUGH.has(o.type) && o.type !== 'french' && lv.walls.find((x) => x.id === o.wall)
      if (!w || w.thickness > 0.35) continue // an opening in something that deep is a recess, not a way through
      const len = Math.hypot(w.to[0] - w.from[0], w.to[1] - w.from[1]) || 1
      const ux = (w.to[0] - w.from[0]) / len, uz = (w.to[1] - w.from[1]) / len
      for (const side of [-1, 1]) {
        const d = side * (w.thickness / 2 + 0.45) // where you stand once through, not at the frame
        const p: Vec2 = [w.from[0] + ux * o.offset - uz * d, w.from[1] + uz * o.offset + ux * d]
        if (pointInPoly(p, room.polygon)) doors.push(p)
      }
    }
    if (!doors.length) continue
    // what stands on the floor and stays there
    const blockers = shapes.filter((s) => !MOVABLE.has(s.it.catalog) && span(CATALOG[s.it.catalog])[0] * s.it.scale[1] + s.it.position[1] - level.elevation < 0.5
      && s.fp.some((p) => pointInPoly(p, room.polygon)))
    if (!blockers.length) continue
    const c: Vec2 = [room.polygon.reduce((a, p) => a + p[0], 0) / room.polygon.length, room.polygon.reduce((a, p) => a + p[1], 0) / room.polygon.length]
    const targets = doors.length > 1 ? doors.slice(1) : [c]
    const widths = widest(room.polygon, blockers, doors[0], targets)
    const blamed = new Set<string>()
    widths.forEach((w, n) => {
      if (w >= WALKWAY_MIN) return
      // whose fault: the piece that, taken away, opens the way most. None does: it is the room's own shape.
      let best = { id: '', gain: 0.15 }
      for (const b of blockers) {
        const gain = widest(room.polygon, blockers.filter((x) => x !== b), doors[0], [targets[n]])[0] - w
        if (gain > best.gain) best = { id: b.it.id, gain }
      }
      if (best.id && !blamed.has(best.id)) { blamed.add(best.id); out.push({ item: best.id, kind: 'walkway', other: room.id, soft: true, value: w }) }
    })
  }

  // 2. doors and drawers of the furniture itself
  for (const s of shapes) {
    if (!OPENS.has(s.it.catalog)) continue
    const e = CATALOG[s.it.catalog]
    const hw = (e.size[0] * s.it.scale[0]) / 2 - 0.04, hd = (e.size[2] * s.it.scale[2]) / 2
    const cs = Math.cos(s.it.rotationY), sn = Math.sin(s.it.rotationY)
    // the front is local +z (the back goes against the wall)
    const zone = ([[-hw, hd + 0.02], [hw, hd + 0.02], [hw, hd + FRONT], [-hw, hd + FRONT]] as Vec2[])
      .map(([x, z]): Vec2 => [s.it.position[0] + x * cs + z * sn, s.it.position[2] - x * sn + z * cs])
    const top = s.it.position[1] + e.size[1] * s.it.scale[1]
    const hit = shapes.find((b) => b !== s && !MOVABLE.has(b.it.catalog) && overlap(zone, b.fp)
      && CATALOG[b.it.catalog].size[2] * b.it.scale[2] > 0.06 // a picture flat on the side wall is in nobody's way
      && span(CATALOG[b.it.catalog])[0] * b.it.scale[1] + b.it.position[1] < top // not something hung above it
      && !(e.category === 'Cuisine' && CATALOG[b.it.catalog].category === 'Cuisine')) // a fitted run turns corners
    const wall = hit ? undefined : lv.walls.find((w) => overlap(zone, band(w.from, w.to, w.thickness / 2)))
    if (hit || wall) out.push({ item: s.it.id, kind: 'front', other: hit ? hit.it.id : `wall:${wall!.id}`, soft: true })
  }

  // 3. how far the sofa is from the TV
  for (const s of shapes) {
    const inches = TVS[s.it.catalog]
    if (!inches) continue
    const room = roomOf(s.it)
    const seats = shapes.filter((b) => SEATS.has(b.it.catalog) && roomOf(b.it) === room)
    if (!room || !seats.length) continue
    const diag = inches * 0.0254 * s.it.scale[0]
    const [d, seat] = seats.map((b) => [Math.hypot(b.it.position[0] - s.it.position[0], b.it.position[2] - s.it.position[2]), b] as const).sort((a, b) => a[0] - b[0])[0]
    if (d < diag * 0.9 || d > diag * 3.2) out.push({ item: s.it.id, kind: 'tv', other: seat.it.id, soft: true, value: d })
  }
  return out
}
