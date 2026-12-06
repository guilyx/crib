// Drawing a staircase: a straight flight from where the user starts dragging to where they let go,
// climbing exactly one storey. The step count comes from the height (18 cm risers at most, the
// comfortable limit in most building codes); the going is what the drawn length leaves per step.
import type { Level, Stair, Vec2 } from './types'

const MAX_RISE = 0.18
const HEADROOM = 2.0

export function drawStair(a: Vec2, b: Vec2, level: Level, width = 0.9): Stair | null {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1])
  if (len < 0.6) return null
  const climb = level.height + level.slab
  const steps = Math.max(2, Math.ceil(climb / MAX_RISE - 1e-9)) // 2.7 / 0.18 is 15.000…1 in floating point
  return {
    id: `st_${Math.random().toString(36).slice(2, 10)}`,
    from: a, dir: [(b[0] - a[0]) / len, (b[1] - a[1]) / len], width,
    steps, rise: climb / steps, run: len / steps, z0: level.elevation,
  }
}

/** Comfort check (Blondel's rule): two risers plus one going should be 60–65 cm. */
export const comfortable = (s: Stair) => Math.abs(2 * s.rise + s.run - 0.625) <= 0.04

/** The opening the flight needs in the floor above: from the first step where a person would hit
 *  their head on that floor's underside, to the top. */
export function stairwell(s: Stair, level: Level): Vec2[] {
  const underside = level.elevation + level.height
  let first = 0
  while (first < s.steps && underside - (s.z0 + s.rise * (first + 1)) >= HEADROOM) first++
  const t0 = first * s.run, t1 = s.steps * s.run + 0.05
  const [dx, dz] = s.dir, nx = -dz * (s.width / 2 + 0.05), nz = dx * (s.width / 2 + 0.05)
  const at = (t: number): Vec2 => [s.from[0] + dx * t, s.from[1] + dz * t]
  const p = at(t0), q = at(t1)
  const r = (v: number) => Math.round(v * 1000) / 1000
  return ([[p[0] + nx, p[1] + nz], [q[0] + nx, q[1] + nz], [q[0] - nx, q[1] - nz], [p[0] - nx, p[1] - nz]] as Vec2[]).map(([x, z]) => [r(x), r(z)])
}
