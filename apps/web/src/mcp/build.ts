// Building from words: what an agent says ("a 4 × 3 m kitchen east of the living room, a window on
// its south side") turned into the plan's rooms, walls and openings. Plan metres: x grows east, y
// grows south.
import type { Opening, Room, Vec2, Wall } from '../lib/types'

export type Side = 'north' | 'south' | 'east' | 'west'
const DIR: Record<Side, Vec2> = { north: [0, -1], south: [0, 1], east: [1, 0], west: [-1, 0] }

export const rect = (x: number, y: number, w: number, d: number): Vec2[] => [[x, y], [x + w, y], [x + w, y + d], [x, y + d]]

const signedArea = (poly: Vec2[]) => poly.reduce((a, p, i) => { const q = poly[(i + 1) % poly.length]; return a + p[0] * q[1] - q[0] * p[1] }, 0) / 2

/** A segment's frame: length, unit direction, and where a point falls along it and off it. */
function frame(a: Vec2, b: Vec2) {
  const L = Math.hypot(b[0] - a[0], b[1] - a[1]), u: Vec2 = [(b[0] - a[0]) / (L || 1), (b[1] - a[1]) / (L || 1)]
  return {
    L, u,
    along: (p: Vec2) => (p[0] - a[0]) * u[0] + (p[1] - a[1]) * u[1],
    off: (p: Vec2) => Math.abs((p[0] - a[0]) * u[1] - (p[1] - a[1]) * u[0]),
    at: (t: number): Vec2 => [a[0] + u[0] * t, a[1] + u[1] * t],
  }
}

/** A wall lies along a room's edge when its centre line is within half its thickness (plus a few
 *  cm) of the edge: room outlines may follow wall centres or wall faces. */
const lies = (w: Wall, f: ReturnType<typeof frame>) => {
  const tol = w.thickness / 2 + 0.03
  return f.off(w.from) <= tol && f.off(w.to) <= tol
}

/** The walls a new room needs: one along each stretch of its outline where none stands yet, on the
 *  outside until another room comes to share it. Walls the room now shares with a neighbour along
 *  their whole length (`inner`) become interior walls. */
export function wallsFor(polygon: Vec2[], walls: readonly Wall[], id: () => string): { add: Wall[]; inner: string[] } {
  const add: Wall[] = [], inner: string[] = []
  polygon.forEach((a, i) => {
    const f = frame(a, polygon[(i + 1) % polygon.length])
    let free: [number, number][] = [[0, f.L]]
    for (const w of walls) {
      if (!lies(w, f)) continue
      const s = Math.min(f.along(w.from), f.along(w.to)), e = Math.max(f.along(w.from), f.along(w.to))
      free = free.flatMap(([f0, f1]): [number, number][] => [[f0, Math.min(f1, s)], [Math.max(f0, e), f1]]).filter(([x, y]) => y - x > 0.05)
      if (w.exterior && s >= -0.05 && e <= f.L + 0.05 && !inner.includes(w.id)) inner.push(w.id)
    }
    for (const [t0, t1] of free) add.push({ id: id(), from: f.at(t0), to: f.at(t1), thickness: 0.2, exterior: true })
  })
  return { add, inner }
}

/** The wall runs along one of the outline's edges, within its length. */
export function onOutline(w: Wall, polygon: Vec2[]): boolean {
  return polygon.some((a, i) => {
    const f = frame(a, polygon[(i + 1) % polygon.length])
    return lies(w, f) && [w.from, w.to].every((p) => f.along(p) >= -0.05 && f.along(p) <= f.L + 0.05)
  })
}

/** The room's outline edge facing `side` (the longest one, for an L-shaped room). */
export function sideEdge(room: Room, side: Side): [Vec2, Vec2] | null {
  const p = room.polygon, s = Math.sign(signedArea(p)) || 1, [dx, dy] = DIR[side]
  let best: [Vec2, Vec2] | null = null, len = 0
  p.forEach((a, i) => {
    const b = p[(i + 1) % p.length], f = frame(a, b)
    const n: Vec2 = [s * f.u[1], -s * f.u[0]] // outward normal
    if (n[0] * dx + n[1] * dy > 0.7 && f.L > len) { best = [a, b]; len = f.L }
  })
  return best
}

/** Where a door or window goes: the wall along the room's `side`, at `position` (0 = the side's
 *  west or north end, 1 = the other), clear of the wall's ends and of the openings already on it.
 *  A sentence saying why not when it does not fit. */
export function openingSpot(
  room: Room, side: Side, position: number, width: number, walls: readonly Wall[], openings: readonly Opening[],
): { wall: Wall; offset: number } | string {
  const edge = sideEdge(room, side)
  if (!edge) return `${room.name} has no ${side} side`
  // 0 is the west end of a north or south side and the north end of an east or west one
  const k = side === 'north' || side === 'south' ? 0 : 1
  const [a, b] = edge[0][k] <= edge[1][k] ? edge : [edge[1], edge[0]]
  const f = frame(a, b), p = f.at(Math.min(1, Math.max(0, position)) * f.L)
  const wall = walls.find((w) => {
    if (!lies(w, f)) return false
    const g = frame(w.from, w.to), t = g.along(p)
    return t >= -0.01 && t <= g.L + 0.01
  })
  if (!wall) return `no wall on the ${side} side of ${room.name} at that point`
  const g = frame(wall.from, wall.to), half = width / 2 + 0.05
  if (g.L < 2 * half) return `the wall there is ${g.L.toFixed(2)} m long: too short for ${width} m`
  const offset = Math.min(g.L - half, Math.max(half, g.along(p)))
  const hit = openings.find((o) => o.wall === wall.id && Math.abs(o.offset - offset) < (o.width + width) / 2 + 0.1)
  return hit ? `it would overlap ${hit.type} ${hit.id} on that wall` : { wall, offset: Math.round(offset * 1000) / 1000 }
}
