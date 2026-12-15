// Where the sun is, and which rooms it reaches. Pure maths, no three.js: the 3D view, the path
// tracer and the "direct sun" list all read the same position.
import type { Level, Vec2 } from './types'
import { pointInPoly } from './geometry'

/** Where the home stands. `north` is the compass bearing of the top of the plan (plan −y), in
 *  degrees clockwise: 0 = the top of the plan faces north, 90 = it faces east. */
export interface Site { north: number; latitude: number }
export const DEFAULT_SITE: Site = { north: 0, latitude: 45 }

const RAD = Math.PI / 180

/** Unit vector towards the sun in the scene (x, y up, z). `time` is the solar day, 0..1, 0.5 = noon. */
export function sunVector(time: number, month: number, site: Site = DEFAULT_SITE): [number, number, number] {
  const lat = site.latitude * RAD
  const dayOfYear = (month - 0.5) * 30.44
  const decl = -23.44 * RAD * Math.cos((2 * Math.PI * (dayOfYear + 10)) / 365)
  const h = (time * 24 - 12) * 15 * RAD
  // east, north, up
  const e = -Math.cos(decl) * Math.sin(h)
  const n = Math.cos(lat) * Math.sin(decl) - Math.sin(lat) * Math.cos(decl) * Math.cos(h)
  const u = Math.sin(lat) * Math.sin(decl) + Math.cos(lat) * Math.cos(decl) * Math.cos(h)
  const a = site.north * RAD
  // the plan's top is −z; turning it to bearing `a` turns true north the other way in the scene
  return [e * Math.cos(a) - n * Math.sin(a), u, -(n * Math.cos(a) + e * Math.sin(a))]
}

/** 0 at night, 1 in full daylight, with a short twilight either side of the horizon. */
export function daylight(time: number, month: number, site: Site = DEFAULT_SITE): number {
  const k = Math.min(1, Math.max(0, (sunVector(time, month, site)[1] + 0.08) / 0.4))
  return k * k * (3 - 2 * k)
}

export interface RoomSun { room: string; hours: number; from: number; to: number }

/**
 * Hours of direct sun through each room's windows on one day, and between which times (0..1).
 * shortcut: a window counts as sunlit whenever the sun is above the horizon on its side; nothing
 * outside (the building opposite, a balcony above) shades it. Upgrade when the site has neighbours.
 */
export function roomSun(level: Pick<Level, 'rooms' | 'walls' | 'openings'>, month: number, site: Site = DEFAULT_SITE): RoomSun[] {
  const STEP = 1 / 144 // ten minutes
  const roomAt = (p: Vec2) => level.rooms.find((r) => pointInPoly(p, r.polygon))
  const lit = new Map<string, boolean[]>()
  for (const o of level.openings) {
    if (o.type !== 'window' && o.type !== 'french' && o.type !== 'glassblock') continue
    const w = level.walls.find((x) => x.id === o.wall)
    if (!w) continue
    const len = Math.hypot(w.to[0] - w.from[0], w.to[1] - w.from[1]) || 1
    const ux = (w.to[0] - w.from[0]) / len, uz = (w.to[1] - w.from[1]) / len
    const c: Vec2 = [w.from[0] + ux * o.offset, w.from[1] + uz * o.offset]
    const d = w.thickness / 2 + 0.08
    for (const side of [-1, 1]) {
      const room = roomAt([c[0] - uz * side * d, c[1] + ux * side * d])
      if (!room || room.type === 'outdoor' || roomAt([c[0] + uz * side * d, c[1] - ux * side * d])) continue // not an outside window
      const steps = lit.get(room.id) ?? Array<boolean>(144).fill(false)
      for (let i = 0; i < 144; i++) {
        const [sx, sy, sz] = sunVector((i + 0.5) * STEP, month, site)
        // outward normal is away from the room
        if (sy > 0.03 && sx * uz * side - sz * ux * side > 0.1) steps[i] = true
      }
      lit.set(room.id, steps)
    }
  }
  return [...lit].map(([room, s]) => ({ room, hours: s.filter(Boolean).length / 6, from: s.indexOf(true) * STEP, to: (s.lastIndexOf(true) + 1) * STEP }))
    .filter((r) => r.hours > 0)
}
