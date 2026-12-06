// three.js meshes for the building: floors, ceilings, roof, ground. The numbers come from
// lib/geometry.ts; this is the part that needs the 3D engine.
import * as THREE from 'three'
import { pointInPoly } from '../lib/geometry'
import type { HousePlan, Level, Room, Vec2 } from '../lib/types'

const v2 = (p: Vec2) => new THREE.Vector2(p[0], p[1])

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
