import { describe, expect, it } from 'vitest'
import { samplePlan } from './sample'
import { checkLevel } from './clearance'
import { CATALOG } from './catalog'
import { pointInPoly } from './geometry'
import { furnishLevel, furnishRoom, placeOne, type NewItem } from './layout'
import { snapToWall } from './snap'
import type { DesignItem, Opening, Room, RoomType, Vec2, Wall } from './types'

const T = 0.1 // wall thickness
const room = (type: RoomType, polygon: Vec2[], id = 'r'): Room => ({ id, name: id, type, polygon, floor: 'parquet', wallColor: '#fff', ceiling: true })
/** Walls whose inner face is the (counter-clockwise) polygon edge, as in a real plan. */
const wallsAround = (poly: Vec2[], prefix = 'w'): Wall[] => poly.map((a, i) => {
  const b = poly[(i + 1) % poly.length], l = Math.hypot(b[0] - a[0], b[1] - a[1])
  const ox = ((b[1] - a[1]) / l) * (T / 2), oy = (-(b[0] - a[0]) / l) * (T / 2)
  return { id: `${prefix}${i}`, from: [a[0] + ox, a[1] + oy], to: [b[0] + ox, b[1] + oy], thickness: T, exterior: true }
})
const door = (wall: string, offset: number, width = 0.8): Opening => ({ id: `d_${wall}_${offset}`, wall, type: 'door', offset, width, height: 2.05, sill: 0 })
const win = (wall: string, offset: number, width = 1.2, sill = 0.9): Opening => ({ id: `o_${wall}_${offset}`, wall, type: 'window', offset, width, height: 1.2, sill })

// ---- independent checks (not the solver's own geometry) ----
const fp = (it: NewItem, shrink = 0): Vec2[] => {
  const [w, , d] = CATALOG[it.catalog].size, c = Math.cos(it.rotationY), s = Math.sin(it.rotationY)
  const hw = w / 2 - shrink, hd = d / 2 - shrink
  return [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]].map(([x, z]) => [it.position[0] + x * c + z * s, it.position[2] - x * s + z * c])
}
const rectPoly = (cx: number, cz: number, ux: number, uz: number, w: number, d: number): Vec2[] =>
  [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => [cx + (a * w * ux) / 2 - (b * d * uz) / 2, cz + (a * w * uz) / 2 + (b * d * ux) / 2])
/** Convex polygons overlap by more than 5 mm on every separating axis candidate. */
function overlap(p: Vec2[], q: Vec2[]) {
  for (const poly of [p, q]) for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length], l = Math.hypot(b[0] - a[0], b[1] - a[1]), nx = -(b[1] - a[1]) / l, nz = (b[0] - a[0]) / l
    const pr = (ps: Vec2[]) => ps.map((v) => v[0] * nx + v[1] * nz)
    if (Math.max(...pr(p)) - 0.005 <= Math.min(...pr(q)) || Math.max(...pr(q)) - 0.005 <= Math.min(...pr(p))) return false
  }
  return true
}
/** Every point of a 7 × 7 grid over the footprint (2 cm in) lies in the room. */
const insideRoom = (it: NewItem, poly: Vec2[]) => {
  const [a, b, , d] = fp(it, 0.02)
  for (let i = 0; i <= 6; i++) for (let j = 0; j <= 6; j++) {
    const p: Vec2 = [a[0] + ((b[0] - a[0]) * i) / 6 + ((d[0] - a[0]) * j) / 6, a[1] + ((b[1] - a[1]) * i) / 6 + ((d[1] - a[1]) * j) / 6]
    if (!pointInPoly(p, poly)) return false
  }
  return true
}
const isRug = (it: NewItem) => it.catalog.startsWith('rug')
/** Zone in front of an opening on wall `w`, `depth` deep on each side. */
const zone = (w: Wall, o: Opening, depth: number) => {
  const l = Math.hypot(w.to[0] - w.from[0], w.to[1] - w.from[1]), ux = (w.to[0] - w.from[0]) / l, uz = (w.to[1] - w.from[1]) / l
  return rectPoly(w.from[0] + ux * o.offset, w.from[1] + uz * o.offset, ux, uz, o.width, T + 2 * depth)
}
function expectSound(items: NewItem[], poly: Vec2[], walls: Wall[], openings: Opening[]) {
  for (const it of items) expect([it.catalog, insideRoom(it, poly)]).toEqual([it.catalog, true])
  const solid = items.filter((i) => !isRug(i) && i.catalog !== 'kitchen_wall') // wall cabinets hang above the base units
  for (let i = 0; i < solid.length; i++) for (let j = i + 1; j < solid.length; j++) {
    expect([solid[i].catalog, solid[j].catalog, overlap(fp(solid[i]), fp(solid[j]))]).toEqual([solid[i].catalog, solid[j].catalog, false])
  }
  for (const o of openings) {
    const w = walls.find((x) => x.id === o.wall) as Wall
    const tall = o.type === 'window' ? items.filter((i) => CATALOG[i.catalog].size[1] > 1 && Math.max(CATALOG[i.catalog].size[0], CATALOG[i.catalog].size[2]) > 0.5) : items
    const z = o.type === 'window' ? zone(w, o, 0.3) : zone(w, o, o.width)
    for (const it of tall) expect([o.id, it.catalog, overlap(fp(it), z)]).toEqual([o.id, it.catalog, false])
  }
}
const front = (it: NewItem): Vec2 => [Math.sin(it.rotationY), Math.cos(it.rotationY)]
const back = (it: NewItem): Vec2 => {
  const d = CATALOG[it.catalog].size[2], [fx, fz] = front(it)
  return [it.position[0] - (fx * d) / 2, it.position[2] - (fz * d) / 2]
}
const angle = (a: number, b: number) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)))
const lvl = (walls: Wall[], openings: Opening[]) => ({ walls, openings, elevation: 2.5 })

describe('furnishRoom', () => {
  it('furnishes a 4 × 3.5 m bedroom with the bed away from the door', () => {
    const poly: Vec2[] = [[0, 0], [4, 0], [4, 3.5], [0, 3.5]], walls = wallsAround(poly)
    const openings = [door('w2', 3.3), win('w0', 2)] // door near the west end of the north wall, window south
    const { items, skipped } = furnishRoom(room('bedroom', poly), lvl(walls, openings), [])
    const bed = items.find((i) => i.catalog === 'bed_double') as NewItem
    expect(bed).toBeDefined()
    // headboard flat against a wall, and not the one with the door
    const [bx, bz] = back(bed)
    const onEdge = poly.findIndex((a, i) => {
      const b = poly[(i + 1) % 4], l = Math.hypot(b[0] - a[0], b[1] - a[1])
      return Math.abs(((b[0] - a[0]) * (bz - a[1]) - (b[1] - a[1]) * (bx - a[0])) / l) < 0.02
    })
    expect(onEdge).toBeGreaterThanOrEqual(0)
    expect(onEdge).not.toBe(2)
    expect(items.filter((i) => i.catalog === 'nightstand').length).toBeGreaterThanOrEqual(1)
    expect(items.some((i) => i.catalog.startsWith('wardrobe'))).toBe(true)
    for (const it of items) expect(it.position[1]).toBe(2.5)
    expectSound(items, poly, walls, openings)
    expect(Array.isArray(skipped)).toBe(true)
  })

  it('faces the sofa to the TV, back to the wall exactly as snapToWall would', () => {
    const poly: Vec2[] = [[0, 0], [5, 0], [5, 4], [0, 4]], walls = wallsAround(poly)
    const openings = [door('w3', 0.6), win('w1', 2)]
    const { items } = furnishRoom(room('living', poly), lvl(walls, openings), [])
    const sofa = items.find((i) => i.catalog.startsWith('sofa')) as NewItem, tv = items.find((i) => i.catalog === 'tv_unit') as NewItem
    expect(sofa && tv).toBeTruthy()
    expect(angle(tv.rotationY, sofa.rotationY + Math.PI)).toBeLessThan(1e-3)
    const [fx, fz] = front(sofa), vx = tv.position[0] - sofa.position[0], vz = tv.position[2] - sofa.position[2]
    expect(vx * fx + vz * fz).toBeGreaterThan(2) // the screen is in front of the sofa…
    expect(Math.abs(vx * fz - vz * fx)).toBeLessThan(0.1) // …straight ahead
    const table = items.find((i) => i.catalog === 'coffee_table') as NewItem
    const t = (table.position[0] - sofa.position[0]) * fx + (table.position[2] - sofa.position[2]) * fz
    expect(t).toBeGreaterThan(0.9)
    expect(t).toBeLessThan(vx * fx + vz * fz)

    const snap = snapToWall(walls, sofa.position[0], sofa.position[2], CATALOG[sofa.catalog].size[2])
    expect(snap).not.toBeNull()
    expect(angle(snap?.rotationY ?? NaN, sofa.rotationY)).toBeLessThan(1e-3)
    expect(Math.hypot((snap?.position[0] ?? NaN) - sofa.position[0], (snap?.position[1] ?? NaN) - sofa.position[2])).toBeLessThan(0.005)
    expectSound(items, poly, walls, openings)
  })

  it('lays the kitchen as one contiguous run along a wall', () => {
    const poly: Vec2[] = [[0, 0], [3.6, 0], [3.6, 3], [0, 3]], walls = wallsAround(poly)
    const openings = [door('w3', 0.5), { ...win('w1', 1.5, 1, 1), height: 1 }]
    const { items, skipped } = furnishRoom(room('kitchen', poly), lvl(walls, openings), [])
    const run = items.filter((i) => ['kitchen_base', 'sink_unit', 'stove', 'fridge'].includes(i.catalog))
    for (const id of ['sink_unit', 'stove', 'fridge']) expect(run.map((i) => i.catalog)).toContain(id)
    expect(skipped).not.toContain('stove')
    for (const m of run) expect(angle(m.rotationY, run[0].rotationY)).toBeLessThan(1e-3)
    // backs on one line, modules end to end
    const [fx, fz] = front(run[0]), ux = fz, uz = -fx
    const depth = run.map((m) => back(m)[0] * fx + back(m)[1] * fz)
    for (const d of depth) expect(d).toBeCloseTo(depth[0], 2)
    const spans = run.map((m) => { const c = m.position[0] * ux + m.position[2] * uz, w = CATALOG[m.catalog].size[0] / 2; return [c - w, c + w] }).sort((a, b) => a[0] - b[0])
    for (let i = 1; i < spans.length; i++) expect(spans[i][0] - spans[i - 1][1]).toBeCloseTo(0, 2)
    expectSound(items, poly, walls, openings)

    // a window on the run's wall: base units may go under it, wall cabinets may not
    const p2: Vec2[] = [[0, 0], [3.6, 0], [3.6, 2.4], [0, 2.4]], w2 = wallsAround(p2), o2 = [door('w2', 0.6), { ...win('w0', 1.8, 1, 1), height: 1 }]
    const k2 = furnishRoom(room('kitchen', p2), lvl(w2, o2), []).items
    const cabinets = k2.filter((i) => i.catalog === 'kitchen_wall')
    expect(cabinets.length).toBeGreaterThan(0)
    for (const c of cabinets) expect(overlap(fp(c), zone(w2[0], o2[1], 0.3))).toBe(false)
    expect(k2.some((i) => i.catalog !== 'kitchen_wall' && overlap(fp(i), zone(w2[0], o2[1], 0.3)))).toBe(true)
    expectSound(k2, p2, w2, o2)
  })

  it('keeps free-standing pieces out of the notch of a U-shaped room', () => {
    // the centroid, where the table would like to be, is in the notch between the arms
    const poly: Vec2[] = [[0, 0], [6, 0], [6, 3], [3.5, 3], [3.5, 0.8], [2.5, 0.8], [2.5, 3], [0, 3]], walls = wallsAround(poly)
    const { items } = furnishRoom(room('outdoor', poly), lvl(walls, []), [])
    expect(items.some((i) => i.catalog === 'garden_table')).toBe(true)
    expectSound(items, poly, walls, [])
  })

  it('ignores extra points along a wall', () => {
    const poly: Vec2[] = [[0, 0], [2, 0], [4, 0], [4, 3.5], [4, 3.5], [0, 3.5], [0, 2]], walls = wallsAround([[0, 0], [4, 0], [4, 3.5], [0, 3.5]])
    const plain = furnishRoom(room('bedroom', [[0, 0], [4, 0], [4, 3.5], [0, 3.5]]), lvl(walls, []), [])
    expect(furnishRoom(room('bedroom', poly), lvl(walls, []), [])).toEqual(plain)
  })

  it('works in an L-shaped room', () => {
    const poly: Vec2[] = [[0, 0], [6, 0], [6, 3], [3, 3], [3, 6], [0, 6]], walls = wallsAround(poly)
    const openings = [door('w2', 1.5, 0.9), win('w0', 1.5), win('w4', 1.5)]
    const { items } = furnishRoom(room('living', poly), lvl(walls, openings), [])
    expect(items.some((i) => i.catalog.startsWith('sofa'))).toBe(true)
    expect(items.some((i) => i.catalog === 'dining_table')).toBe(true) // 27 m²
    expectSound(items, poly, walls, openings)
  })

  it('leaves existing furniture alone', () => {
    const poly: Vec2[] = [[0, 0], [4, 0], [4, 3.5], [0, 3.5]], walls = wallsAround(poly)
    const existing: DesignItem[] = [{ id: 'x', catalog: 'wardrobe_3', level: 'l', position: [2, 2.5, 3.2], rotationY: Math.PI, scale: [1, 1, 1] }]
    const { items } = furnishRoom(room('bedroom', poly), lvl(walls, []), existing)
    const all = [...items, existing[0]]
    expectSound(all, poly, walls, [])
  })

  it('copes with a 1 × 1 m room', () => {
    const poly: Vec2[] = [[0, 0], [1, 0], [1, 1], [0, 1]], walls = wallsAround(poly)
    for (const type of ['bedroom', 'living', 'kitchen', 'bathroom', 'wc', 'garage', 'corridor', 'storage', 'outdoor', 'stairs', 'laundry'] as RoomType[]) {
      const { items, skipped } = furnishRoom(room(type, poly), lvl(walls, [door('w0', 0.5)]), [])
      expect(items.length).toBeLessThanOrEqual(2)
      expect(Array.isArray(skipped)).toBe(true)
    }
    expect(furnishRoom(room('living', [[0, 0], [1, 0]]), lvl([], []), [])).toEqual({ items: [], skipped: [] })
  })

  it('is deterministic, and compact furnishes less', () => {
    const poly: Vec2[] = [[0, 0], [6, 0], [6, 5], [0, 5]], walls = wallsAround(poly), l = lvl(walls, [door('w3', 1), win('w0', 3)])
    const a = furnishRoom(room('living', poly), l, []), b = furnishRoom(room('living', poly), l, [])
    expect(a).toEqual(b)
    expect(furnishRoom(room('living', poly), l, [], { style: 'compact' }).items.length).toBeLessThan(a.items.length)
  })
})

describe('furnishLevel', () => {
  // ten 4 × 4 m rooms in two rows, a door between neighbours, windows outside
  const level = () => {
    const types: RoomType[] = ['living', 'kitchen', 'bedroom', 'bedroom', 'bathroom', 'wc', 'corridor', 'storage', 'bedroom', 'laundry']
    const rooms: Room[] = [], walls: Wall[] = [], openings: Opening[] = []
    types.forEach((type, k) => {
      const x = (k % 5) * 4, y = Math.floor(k / 5) * 4, poly: Vec2[] = [[x, y], [x + 4, y], [x + 4, y + 4], [x, y + 4]]
      rooms.push(room(type, poly, `r${k}`))
      walls.push(...wallsAround(poly, `r${k}_`))
      openings.push(door(`r${k}_1`, 1), win(`r${k}_${k < 5 ? 0 : 2}`, 2))
    })
    return { id: 'l1', name: 'L1', elevation: 0, height: 2.6, slab: 0.2, rooms, walls, openings }
  }

  it('furnishes empty rooms only, with the given types', () => {
    const existing: DesignItem[] = [{ id: 'x', catalog: 'plant', level: 'l1', position: [2, 0, 2], rotationY: 0, scale: [1, 1, 1] }]
    const { items, skipped } = furnishLevel(level(), existing, { r1: 'bedroom', r2: { type: 'kitchen' } })
    expect(items.every((i) => i.level === 'l1')).toBe(true)
    const inRoom = (k: number) => items.filter((i) => pointInPoly([i.position[0], i.position[2]], level().rooms[k].polygon))
    expect(inRoom(0)).toEqual([]) // already has a plant
    expect(inRoom(1).some((i) => i.catalog.startsWith('bed'))).toBe(true)
    expect(inRoom(2).some((i) => i.catalog === 'stove')).toBe(true)
    expect(typeof skipped).toBe('object')
    expect(furnishLevel(level(), existing, { r1: 'bedroom', r2: { type: 'kitchen' } })).toEqual({ items, skipped })
  })

  it('furnishes a 10-room level in under 50 ms', () => {
    const l = level()
    furnishLevel(l, []) // warm-up: the first call pays for JIT compilation
    let best = Infinity
    for (let i = 0; i < 3; i++) {
      const t = performance.now()
      const { items } = furnishLevel(l, [])
      best = Math.min(best, performance.now() - t)
      expect(items.length).toBeGreaterThan(20)
    }
    expect(best).toBeLessThan(50)
  })
})

describe('agrees with the clash check', () => {
  it('furnishes the empty sample house without a single clash', () => {
    const plan = samplePlan('s', 'S')
    const r = furnishLevel(plan.levels[0], [])
    const items = r.items.map((i, n) => ({ ...i, id: `f${n}` }))
    expect(items.length).toBeGreaterThan(20)
    expect(checkLevel(plan, { version: 2, items, rooms: {}, scenes: {}, walls: {}, addedWalls: [], openings: {}, addedOpenings: [] }, plan.levels[0].id)).toEqual([])
  })
})


describe('placeOne', () => {
  // 5 × 4 m living room, window in the middle of the south wall (y = 0), door on the north wall
  const poly: Vec2[] = [[0, 0], [5, 0], [5, 4], [0, 4]]
  const walls = wallsAround(poly)
  const level = { walls, openings: [win('w0', 2.5, 1.6), door('w2', 1)], elevation: 0 }
  const r = room('living', poly)
  const faces = (it: NewItem, [x, z]: Vec2) => Math.sin(it.rotationY) * (x - it.position[0]) + Math.cos(it.rotationY) * (z - it.position[2])

  it('puts a sofa against the wall opposite the window, facing it', () => {
    const it = placeOne(r, level, [], 'sofa_3', { face: 'window' })!
    expect(it.position[2]).toBeGreaterThan(3) // the north half: its back to the far wall
    expect(faces(it, [2.5, 0])).toBeGreaterThan(0.9 * Math.hypot(it.position[0] - 2.5, it.position[2]))
    expectSound([it], poly, walls, level.openings)
  })

  it('turns a free-standing armchair towards the door, and keeps a resized piece at its size', () => {
    const chair = placeOne(r, level, [], 'armchair', { face: 'door' })!
    expect(faces(chair, [1, 4])).toBeGreaterThan(0)
    const sofa = placeOne(r, level, [], 'sofa_2', { scale: [1.25, 1, 1] })!
    expect(sofa.scale).toEqual([1.25, 1, 1])
  })

  it('avoids what is already there and says when nothing fits', () => {
    const first = placeOne(r, level, [], 'bookshelf')!
    const second = placeOne(r, level, [first], 'bookshelf')!
    expect(overlap(fp(first), fp(second))).toBe(false)
    expect(placeOne(room('wc', [[0, 0], [0.9, 0], [0.9, 1.2], [0, 1.2]]), { walls: [], openings: [], elevation: 0 }, [], 'bed_king')).toBeNull()
  })
})
