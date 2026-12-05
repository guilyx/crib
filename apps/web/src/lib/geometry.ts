// Turns the plan (walls + openings + rooms + stairs) into simple boxes/shapes for rendering.
import * as THREE from 'three'
import type { HousePlan, Level, Opening, Room, Stair, Vec2, Wall } from './types'

export interface Box { center: [number, number, number]; size: [number, number, number]; rotY: number }

const v2 = (p: Vec2) => new THREE.Vector2(p[0], p[1])

export function wallLength(w: Wall) {
  return v2(w.from).distanceTo(v2(w.to))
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

export function polygonShape(poly: Vec2[], holes: Vec2[][] = []): THREE.Shape {
  const s = new THREE.Shape(poly.map(v2))
  for (const h of holes) {
    if (h.some((p) => pointInPoly(p, poly)) || h.every((p) => pointInPoly(p, poly))) {
      s.holes.push(new THREE.Path(clipToPoly(h, poly).map(v2)))
    }
  }
  return s
}

/** Axis-aligned clip of a rect hole to a rect polygon (enough for our plans). */
function clipToPoly(h: Vec2[], poly: Vec2[]): Vec2[] {
  const xs = poly.map((p) => p[0]), ys = poly.map((p) => p[1])
  const [minX, maxX, minY, maxY] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]
  const hx = h.map((p) => p[0]), hy = h.map((p) => p[1])
  const x0 = Math.max(minX, Math.min(...hx)), x1 = Math.min(maxX, Math.max(...hx))
  const y0 = Math.max(minY, Math.min(...hy)), y1 = Math.min(maxY, Math.max(...hy))
  return [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]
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

/** Floor geometry for a room: polygon minus any stairwell holes of this level. */
/** Reverse triangle winding so a shape built in the XY plane faces up once laid flat.
 *  (Mirroring on Y is a no-op when every vertex sits at y = 0 — that left surfaces lit from
 *  below and invisible to raycasts.) */
function faceUp(g: THREE.BufferGeometry) {
  const idx = g.getIndex()
  if (idx) {
    const a = idx.array
    for (let i = 0; i < a.length; i += 3) { const t = a[i]; a[i] = a[i + 2]; a[i + 2] = t }
    idx.needsUpdate = true
  }
  g.computeVertexNormals()
  return g
}

export function floorGeometry(room: Room, level: Level) {
  const g = new THREE.ShapeGeometry(polygonShape(room.polygon, level.floorHoles ?? []))
  g.rotateX(Math.PI / 2) // XY shape -> XZ plane; plan y maps to +z, but the normal now points down
  faceUp(g)
  // UVs in metres so textures tile physically
  const pos = g.attributes.position
  const uv = new Float32Array(pos.count * 2)
  for (let i = 0; i < pos.count; i++) { uv[2 * i] = pos.getX(i); uv[2 * i + 1] = pos.getZ(i) }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
  return g
}

/** Ceiling: polygon minus holes of the level above (stairwell). Faces down. */
export function ceilingGeometry(room: Room, above: Level | undefined) {
  const g = new THREE.ShapeGeometry(polygonShape(room.polygon, above?.floorHoles ?? []))
  g.rotateX(Math.PI / 2)
  g.computeVertexNormals()
  return g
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

/** Gable roof prism (ridge along X) as an extruded triangle. */
export function roofGeometry(plan: HousePlan) {
  const { width, depth } = plan.footprint
  const ov = plan.roof.overhang
  const ridge = (depth / 2 + ov) * plan.roof.pitch
  const shape = new THREE.Shape([
    new THREE.Vector2(-(-ov), 0), new THREE.Vector2(-(depth + ov), 0), new THREE.Vector2(-(depth / 2), ridge),
  ])
  const g = new THREE.ExtrudeGeometry(shape, { depth: width + 2 * ov, bevelEnabled: false })
  g.rotateY(Math.PI / 2) // local x -> -Z (we negated y above), local z -> +X
  g.translate(-ov, plan.roof.eave, 0)
  g.computeVertexNormals()
  return g
}

export function groundGeometry(plan: HousePlan) {
  const { width, depth } = plan.footprint
  // Punch the ground where the building actually stands. Using the abstract footprint rectangle
  // left a hole around anything drawn by hand, showing the sky through the lawn.
  const ground = plan.levels[0]
  const building: Vec2[][] = ground?.rooms.length
    ? ground.rooms.map((r) => r.polygon)
    : [[[0, 0], [width, 0], [width, depth], [0, depth]]]
  // a project without a driveway has no hole for one — an empty polygon would crash Path
  const holes: Vec2[][] = [...building, plan.site.driveway]
  const s = new THREE.Shape(plan.site.lot.map(v2))
  for (const h of holes) if (h.length >= 3) s.holes.push(new THREE.Path(h.map(v2)))
  const g = new THREE.ShapeGeometry(s)
  g.rotateX(Math.PI / 2)
  faceUp(g)
  return g
}
