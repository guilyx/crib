// Merge of the surveyed plan with the structural edits held in the design layer.
// The plan file is never rewritten: removing a wall or cutting a new window is an override, so a
// design can always be replayed against a re-surveyed plan, and "reset" is one delete away.
import type { AddedOpening, AddedWall, Design, HousePlan, Level, Opening, OpeningType, Wall } from './types'

/** A new opening's size, by kind: what the editor draws and what an agent gets unless it says. */
export const OPENING_SIZES: Record<OpeningType, { width: number; height: number; sill: number }> = {
  door: { width: 0.83, height: 2.04, sill: 0 },
  french: { width: 1.4, height: 2.15, sill: 0 },
  window: { width: 1.2, height: 1.15, sill: 0.95 },
  garage: { width: 2.4, height: 2.0, sill: 0 },
  glassblock: { width: 0.6, height: 0.6, sill: 1.2 },
  hatch: { width: 0.9, height: 2.1, sill: 0 },
}

export interface EffectiveLevel {
  walls: Wall[]
  openings: Opening[]
  /** ids that came from the design rather than the plan — the UI marks them and allows full deletion */
  added: Set<string>
  edited: Set<string>
}

/** Keyed on the level and on the four structural parts of the design it reads — not on the design
 *  itself, which changes every time a chair moves. With structural sharing in the store, the same
 *  inputs mean the same output object, so selectors built on this do not re-render on furniture
 *  edits. */
interface Entry { walls: Design['walls']; addedWalls: Design['addedWalls']; openings: Design['openings']; addedOpenings: Design['addedOpenings']; out: EffectiveLevel }
const cache = new WeakMap<Level, Entry>()
const EMPTY_LEVEL: EffectiveLevel = { walls: [], openings: [], added: new Set(), edited: new Set() }

export function effectiveLevel(plan: HousePlan, design: Design, levelId: string): EffectiveLevel {
  const level = plan.levels.find((l) => l.id === levelId)
  if (!level) return EMPTY_LEVEL
  const hit = cache.get(level)
  if (hit && hit.walls === design.walls && hit.addedWalls === design.addedWalls &&
      hit.openings === design.openings && hit.addedOpenings === design.addedOpenings) return hit.out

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
  cache.set(level, { walls: design.walls, addedWalls: design.addedWalls, openings: design.openings, addedOpenings: design.addedOpenings, out })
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
