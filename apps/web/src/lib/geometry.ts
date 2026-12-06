// Plan geometry: walls, openings, rooms and stairs as plain numbers (boxes, polygons, heights).
// No three.js here, so the 2D editor and the store load without the 3D engine; the meshes built
// from these live in three/meshes.ts.
import type { HousePlan, Level, Opening, Room, Stair, Vec2, Wall } from './types'

export interface Box { center: [number, number, number]; size: [number, number, number]; rotY: number }

export function wallLength(w: Wall) {
  return Math.hypot(w.to[0] - w.from[0], w.to[1] - w.from[1])
}
export function wallAngle(w: Wall) {
  // rotation about Y so that a box along +X aligns with the wall direction in the XZ plane
  return -Math.atan2(w.to[1] - w.from[1], w.to[0] - w.from[0])
}
export function wallPoint(w: Wall, t: number): Vec2 {
  const L = wallLength(w)
  const u = L ? t / L : 0
  return [w.from[0] + (w.to[0] - w.from[0]) * u, w.from[1] + (w.to[1] - w.from[1]) * u]
}

/** Solid wall pieces between/around openings. y0 = bottom elevation, H = wall height. */
export function wallPieces(w: Wall, openings: Opening[], y0: number, H: number): Box[] {
  const L = wallLength(w)
  const rotY = wallAngle(w)
  const ops = openings.filter((o) => o.wall === w.id).sort((a, b) => a.offset - b.offset)
  const boxes: Box[] = []
  const push = (t0: number, t1: number, b: number, h: number) => {
    if (t1 - t0 < 1e-3 || h < 1e-3) return
    const c = wallPoint(w, (t0 + t1) / 2)
    boxes.push({ center: [c[0], y0 + b + h / 2, c[1]], size: [t1 - t0, h, w.thickness], rotY })
  }
  let cursor = 0
  for (const o of ops) {
    const a = Math.max(0, o.offset - o.width / 2)
    const b = Math.min(L, o.offset + o.width / 2)
    push(cursor, a, 0, H)
    if (o.sill > 0) push(a, b, 0, o.sill)
    const top = o.sill + o.height
    if (top < H) push(a, b, top, H - top)
    cursor = b
  }
  push(cursor, L, 0, H)
  return boxes
}

export interface OpeningPlacement { opening: Opening; center: [number, number, number]; rotY: number; thickness: number }
export function placeOpenings(w: Wall, openings: Opening[], y0: number): OpeningPlacement[] {
  const rotY = wallAngle(w)
  return openings.filter((o) => o.wall === w.id).map((o) => {
    const c = wallPoint(w, o.offset)
    return { opening: o, center: [c[0], y0 + o.sill + o.height / 2, c[1]], rotY, thickness: w.thickness }
  })
}

export function pointInPoly(p: Vec2, poly: Vec2[]) {
  let inside = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j]
    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) inside = !inside
  }
  return inside
}

export function polyArea(poly: Vec2[]) {
  let a = 0
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) a += (poly[j][0] + poly[i][0]) * (poly[j][1] - poly[i][1])
  return Math.abs(a / 2)
}

export function polyBounds(poly: Vec2[]) {
  const xs = poly.map((p) => p[0]), ys = poly.map((p) => p[1])
  return { minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) }
}

/** Centre and radius (metres) of what is drawn on a level, to point the camera at it.
 *  The footprint is only a default size: a traced or generated plan can be bigger or elsewhere. */
export function levelFrame(plan: HousePlan, level: Level): { center: Vec2; radius: number } {
  const pts: Vec2[] = [...level.walls.flatMap((w) => [w.from, w.to]), ...level.rooms.flatMap((r) => r.polygon)]
  if (!pts.length) pts.push([0, 0], [plan.footprint.width, plan.footprint.depth])
  const b = polyBounds(pts)
  return { center: [(b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2], radius: Math.max(1, Math.hypot(b.maxX - b.minX, b.maxY - b.minY) / 2) }
}

export function stairBoxes(s: Stair): Box[] {
  const rotY = -Math.atan2(s.dir[1], s.dir[0])
  const out: Box[] = []
  for (let i = 0; i < s.steps; i++) {
    const cx = s.from[0] + s.dir[0] * s.run * (i + 0.5)
    const cz = s.from[1] + s.dir[1] * s.run * (i + 0.5)
    const top = s.descending ? s.z0 + s.rise * (s.steps - 1 - i) : s.z0 + s.rise * (i + 1)
    const h = s.descending ? Math.max(0.02, top - s.z0 + 0.02) : s.rise * (i + 1)
    out.push({ center: [cx, top - h / 2, cz], size: [s.run, h, s.width], rotY })
  }
  return out
}

/** Floor elevation under a point for walking: stairs are ramps, otherwise the level's slab. */
export function floorHeightAt(plan: HousePlan, levelId: string, x: number, z: number, currentY?: number): { y: number; level: string } {
  for (const level of plan.levels) {
    for (const s of level.stairs ?? []) {
      // project point onto stair axis
      const dx = x - s.from[0], dz = z - s.from[1]
      const along = dx * s.dir[0] + dz * s.dir[1]
      const across = Math.abs(-dx * s.dir[1] + dz * s.dir[0])
      const len = s.steps * s.run
      if (along >= -0.3 && along <= len + 0.3 && across <= s.width / 2 + 0.05) {
        const t = Math.min(Math.max(along / len, 0), 1)
        const yTop = s.z0 + s.rise * s.steps
        const y = s.descending ? yTop - (yTop - s.z0) * t : s.z0 + (yTop - s.z0) * t
        if (currentY !== undefined && Math.abs(y - currentY) > 0.9) continue // ramp is above/below us (other level)
        // which level are we closest to?
        const near = plan.levels.reduce((best, l) => (Math.abs(l.elevation - y) < Math.abs(best.elevation - y) ? l : best), plan.levels[0])
        return { y, level: t > 0.5 || s.descending ? near.id : levelId }
      }
    }
  }
  const level = plan.levels.find((l) => l.id === levelId) ?? plan.levels[0]
  // outside the footprint -> garden level (or driveway)
  const inside = level.rooms.some((r) => pointInPoly([x, z], r.polygon))
  if (!inside) {
    if (pointInPoly([x, z], plan.site.driveway)) return { y: plan.site.drivewayZ, level: plan.levels[0].id }
    const fp = plan.footprint
    if (x < 0 || x > fp.width || z < 0 || z > fp.depth) return { y: plan.site.groundZ, level: levelId }
  }
  return { y: level.elevation, level: level.id }
}

export function roomAt(plan: HousePlan, levelId: string, x: number, z: number): Room | null {
  const level = plan.levels.find((l) => l.id === levelId)
  return level?.rooms.find((r) => pointInPoly([x, z], r.polygon)) ?? null
}

/** Edges of an outdoor room (balcony/terrace) that are outside the house footprint → railings. */
export function railingEdges(room: Room, plan: HousePlan): [Vec2, Vec2][] {
  const { width, depth } = plan.footprint
  const out: [Vec2, Vec2][] = []
  for (let i = 0; i < room.polygon.length; i++) {
    const a = room.polygon[i], b = room.polygon[(i + 1) % room.polygon.length]
    const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2
    const onHouse = mx > 0.05 && mx < width - 0.05 && my > 0.05 && my < depth - 0.05
    if (!onHouse) out.push([a, b])
  }
  return out
}
