// Merge of the surveyed plan with the structural edits held in the design layer.
// The plan file is never rewritten: removing a wall or cutting a new window is an override, so a
// design can always be replayed against a re-surveyed plan, and "reset" is one delete away.
import type { AddedOpening, AddedWall, Design, HousePlan, Level, Opening, Wall } from './types'

export interface EffectiveLevel {
  walls: Wall[]
  openings: Opening[]
  /** ids that came from the design rather than the plan — the UI marks them and allows full deletion */
  added: Set<string>
  edited: Set<string>
}

const cache = new WeakMap<Design, Map<string, { level: Level; out: EffectiveLevel }>>()

export function effectiveLevel(plan: HousePlan, design: Design, levelId: string): EffectiveLevel {
  const level = plan.levels.find((l) => l.id === levelId)
  if (!level) return { walls: [], openings: [], added: new Set(), edited: new Set() }
  let byLevel = cache.get(design)
  if (!byLevel) { byLevel = new Map(); cache.set(design, byLevel) }
  const hit = byLevel.get(levelId)
  if (hit && hit.level === level) return hit.out

  const wallEdits = design.walls ?? {}
  const openingEdits = design.openings ?? {}
  const added = new Set<string>()
  const edited = new Set<string>()

  const walls: Wall[] = []
  for (const w of level.walls) {
    const e = wallEdits[w.id]
    if (e?.removed) continue
    if (e) { edited.add(w.id); walls.push({ ...w, thickness: e.thickness ?? w.thickness, height: e.height ?? w.height }) }
    else walls.push(w)
  }
  for (const w of (design.addedWalls ?? []) as AddedWall[]) {
    if (w.level !== levelId) continue
    const e = wallEdits[w.id]
    if (e?.removed) continue
    added.add(w.id)
    walls.push({ ...w, thickness: e?.thickness ?? w.thickness, height: e?.height ?? w.height })
  }

  const live = new Set(walls.map((w) => w.id))
  const openings: Opening[] = []
  const patch = (o: Opening) => {
    const e = openingEdits[o.id]
    if (e?.removed || !live.has(o.wall)) return
    if (e) {
      edited.add(o.id)
      openings.push({ ...o, width: e.width ?? o.width, height: e.height ?? o.height, sill: e.sill ?? o.sill, offset: e.offset ?? o.offset, type: e.type ?? o.type })
    } else openings.push(o)
  }
  for (const o of level.openings) patch(o)
  for (const o of (design.addedOpenings ?? []) as AddedOpening[]) {
    if (o.level !== levelId) continue
    added.add(o.id)
    patch(o)
  }

  const out: EffectiveLevel = { walls, openings, added, edited }
  byLevel.set(levelId, { level, out })
  return out
}

/** Wall ids of a level that the design has touched — used to offer "restore original". */
export function hasStructuralEdits(design: Design) {
  return Object.keys(design.walls ?? {}).length > 0 || (design.addedWalls ?? []).length > 0 ||
    Object.keys(design.openings ?? {}).length > 0 || (design.addedOpenings ?? []).length > 0
}

/** Closest point on segment ab to p, as a 0..1 parameter. */
export function projectOnWall(w: Wall, x: number, z: number) {
  const dx = w.to[0] - w.from[0], dz = w.to[1] - w.from[1]
  const len2 = dx * dx + dz * dz || 1
  const t = Math.max(0, Math.min(1, ((x - w.from[0]) * dx + (z - w.from[1]) * dz) / len2))
  return { t, offset: t * Math.sqrt(len2), length: Math.sqrt(len2) }
}
