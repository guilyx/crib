import { describe, expect, it } from 'vitest'
import { CATALOG } from './catalog'
import { pointInPoly } from './geometry'
import { isRoomPlan, parseRoomPlan } from './roomplan'
import type { Vec2, Wall } from './types'

// Synthetic scans in the JSON shape Swift's JSONEncoder gives a CapturedRoom / CapturedStructure
// (same keys, explicit nulls, empty arrays), built here because the real exports found online carry
// no licence that allows copying them.

const FLOOR = -1.3 // ARKit's origin is the phone, so the floor sits about 1.3 m below it
let uid = 0
const uuid = () => `00000000-0000-4000-8000-${String(++uid).padStart(12, '0')}`
const deg = Math.PI / 180

/** A scene whose plan is drawn in (x, z) and then turned by `yaw` about the origin, like a scan
 *  started with the phone pointing anywhere. */
function scene(yaw = 0) {
  const c = Math.cos(yaw), s = Math.sin(yaw)
  // column-major, yaw `a` about +y in the three.js sense: local +x → (cos a, 0, -sin a)
  const place = (a: number, x: number, y: number, z: number) => {
    const b = a + yaw
    return [Math.cos(b), 0, -Math.sin(b), 0, 0, 1, 0, 0, Math.sin(b), 0, Math.cos(b), 0, c * x + s * z, y, -s * x + c * z, 1]
  }
  const surface = (cat: object, a: number, at: number[], dimensions: number[], extra: object = {}) => ({
    category: cat, completedEdges: [], confidence: { high: {} }, curve: null, dimensions, identifier: uuid(),
    parentIdentifier: null as string | null, polygonCorners: [], story: 0, transform: place(a, at[0], at[1], at[2]), ...extra,
  })
  /** Wall from a to b. RoomPlan's normal (local +z) is then on the left, inside a counter-clockwise
   *  room (x right, z up). */
  const wall = (a: Vec2, b: Vec2, h = 2.5, extra: object = {}) => surface({ wall: {} }, Math.atan2(a[1] - b[1], b[0] - a[0]),
    [(a[0] + b[0]) / 2, FLOOR + h / 2, (a[1] + b[1]) / 2], [Math.hypot(b[0] - a[0], b[1] - a[1]), h, 0], extra)
  /** Door, window or opening `along` metres from the wall's start, with a parent link or not. */
  const opening = (cat: object, w: { identifier: string }, from: Vec2, to: Vec2, along: number, width: number, height: number, sill: number, linked: boolean) => {
    const L = Math.hypot(to[0] - from[0], to[1] - from[1]), u = [(to[0] - from[0]) / L, (to[1] - from[1]) / L]
    return surface(cat, Math.atan2(from[1] - to[1], to[0] - from[0]), [from[0] + u[0] * along, FLOOR + sill + height / 2, from[1] + u[1] * along],
      [width, height, 0], { parentIdentifier: linked ? w.identifier : null })
  }
  const object = (cat: string, a: number, at: Vec2, dimensions: number[], attributes: object = {}, lift = 0) => ({
    attributes, category: { [cat]: {} }, confidence: { medium: {} }, dimensions, identifier: uuid(), parentIdentifier: null,
    story: 0, transform: place(a, at[0], FLOOR + lift + dimensions[1] / 2, at[1]),
  })
  /** Floor outline in the floor's own plane: local x = world x, local y = world -z, local z = up. */
  const floor = (poly: Vec2[]) => {
    const xs = poly.map((p) => p[0]), zs = poly.map((p) => p[1])
    const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cz = (Math.min(...zs) + Math.max(...zs)) / 2
    const f = surface({ floor: {} }, 0, [cx, FLOOR, cz], [Math.max(...xs) - Math.min(...xs), Math.max(...zs) - Math.min(...zs), 0])
    const t = f.transform // turn the wall-style transform (local z = room side) into a floor's
    f.transform = [t[0], 0, t[2], 0, -t[8], 0, -t[10], 0, 0, 1, 0, 0, t[12], t[13], t[14], 1]
    return { ...f, polygonCorners: poly.map(([x, z]) => [x - cx, cz - z, 0]) }
  }
  const room = (poly: Vec2[], parts: { walls?: ReturnType<typeof wall>[]; doors?: object[]; windows?: object[]; openings?: object[]; objects?: object[]; sections?: object[]; floor?: boolean }) => ({
    coreModel: 'synthetic', doors: [], floors: parts.floor === false ? [] : [floor(poly)], identifier: uuid(), objects: [], openings: [],
    referenceOriginTransform: place(0, 0, 0, 0), sections: [], story: 0, version: 2, walls: poly.map((p, i) => wall(p, poly[(i + 1) % poly.length])), windows: [],
    ...parts,
  })
  return { wall, opening, object, floor, room }
}

const RECT: Vec2[] = [[0, 0], [4, 0], [4, 3], [0, 3]] // back, right, front, left: yaw 0°, 270°, 180°, 90°

function bedroom() {
  const S = scene()
  const walls = RECT.map((p, i) => S.wall(p, RECT[(i + 1) % 4]))
  return S.room(RECT, {
    walls,
    doors: [S.opening({ door: { isOpen: false } }, walls[2], RECT[2], RECT[3], 3, 0.9, 2.05, 0, true)], // x = 1 on the front wall
    windows: [S.opening({ window: {} }, walls[1], RECT[1], RECT[2], 1.5, 1.2, 1.1, 0.95, false)], // no parent: matched by distance
    objects: [
      S.object('bed', 0, [2, 1], [1.6, 0.5, 2]), // headboard on the back wall, foot towards +z
      S.object('storage', 90 * deg, [0.3, 2.2], [1.2, 2.2, 0.6], { StorageType: 'cabinet' }), // back on the left wall, facing +x
      S.object('fireplace', 180 * deg, [3, 2.8], [1.2, 1, 0.4]),
    ],
  })
}

const ends = (walls: Wall[]) => walls.flatMap((w) => [w.from, w.to])
const near = (p: Vec2, q: Vec2, eps = 1e-6) => Math.hypot(p[0] - q[0], p[1] - q[1]) < eps
/** Every wall end is also the end of another wall: the outline is closed. */
const closed = (walls: Wall[]) => ends(walls).every((p, i) => ends(walls).some((q, j) => Math.floor(j / 2) !== Math.floor(i / 2) && near(p, q)))
const axisAligned = (w: Wall) => Math.abs(w.from[0] - w.to[0]) < 1e-3 || Math.abs(w.from[1] - w.to[1]) < 1e-3

describe('parseRoomPlan: one CapturedRoom', () => {
  const r = parseRoomPlan(bedroom())

  it('summarises what came in and what did not', () => {
    expect(r.notes[0]).toBe('Imported 4 walls, 1 door, 1 window, 2 objects (1 skipped: fireplace)')
    expect(r.notes).toHaveLength(1)
  })

  it('keeps the scanned surfaces as the inner wall faces, with closed corners, from (0.5, 0.5)', () => {
    expect(closed(r.walls)).toBe(true)
    // centre lines sit 6 cm outside the 4 × 3 m scanned room, the whole plan moved to start at 0.5
    expect(r.walls.map((w) => [w.from, w.to])).toEqual([
      [[0.5, 0.5], [4.62, 0.5]], [[4.62, 0.5], [4.62, 3.62]], [[4.62, 3.62], [0.5, 3.62]], [[0.5, 3.62], [0.5, 0.5]],
    ])
    expect(r.walls.every((w) => w.thickness === 0.12 && w.height === 2.5 && !w.exterior)).toBe(true)
    expect(r.walls.map((w) => w.id)).toEqual(['rp_w1', 'rp_w2', 'rp_w3', 'rp_w4'])
  })

  it('outlines the room from the floor polygon and types it from the bed', () => {
    expect(r.rooms).toHaveLength(1)
    expect(r.rooms[0]).toMatchObject({ name: 'Bedroom', type: 'bedroom', floor: 'parquet', wallColor: '#efeae2', ceiling: true })
    expect(r.rooms[0].polygon).toEqual([[0.56, 0.56], [4.56, 0.56], [4.56, 3.56], [0.56, 3.56]])
  })

  it('puts the door (by parentIdentifier) and the window (by distance) on their walls', () => {
    const [door, win] = r.openings
    expect(door).toMatchObject({ wall: 'rp_w3', type: 'door', sill: 0, width: 0.9, height: 2.05 })
    expect(door.offset).toBeCloseTo(3.06) // from the front wall's start at x = 4.06 to x = 1
    expect(win).toMatchObject({ wall: 'rp_w2', type: 'window', width: 1.2, height: 1.1, exterior: true })
    expect(win.offset).toBeCloseTo(1.56)
    expect(win.sill).toBeCloseTo(0.95)
  })

  it('maps furniture to the catalog, facing the way it was scanned', () => {
    const [bed, wardrobe] = r.items
    expect(bed).toEqual({ catalog: 'bed_queen', position: [2.56, 0, 1.56], rotationY: 0, scale: [1, 0.53, 1] })
    expect(wardrobe.catalog).toBe('wardrobe_2')
    expect(wardrobe.position).toEqual([0.86, 0, 2.76])
    expect(wardrobe.rotationY).toBeCloseTo(Math.PI / 2) // front (+z) turned to +x, away from the left wall
    expect(wardrobe.scale).toEqual([1, 1, 1])
  })

  it('takes the level id for ids and the level elevation for items', () => {
    const l = parseRoomPlan(bedroom(), { levelId: 'r1', elevation: 2.7 })
    expect(l.walls[0].id).toBe('r1_w1')
    expect(l.openings[0].wall).toBe('r1_w3')
    expect(l.rooms[0].id).toBe('r1_r1')
    expect(l.items.every((i) => i.position[1] === 2.7)).toBe(true)
  })
})

describe('parseRoomPlan: orientation', () => {
  // An L with its notch at the back right (x 2..4, z 0..2), scanned 20° off the axes, iOS 16 style:
  // no floors, stories or parent links, so the outline comes from the walls.
  const L: Vec2[] = [[0, 0], [2, 0], [2, 2], [4, 2], [4, 4], [0, 4]]
  const S = scene(20 * deg)
  const scan = S.room(L, {
    floor: false,
    objects: [
      S.object('sofa', 90 * deg, [0.45, 3], [2.2, 0.85, 0.9], { SofaType: 'rectangular' }), // back on the left wall
      S.object('television', -90 * deg, [3.95, 3], [1.2, 0.7, 0.1], {}, 1), // on the right wall, facing the sofa
    ],
  })
  const r = parseRoomPlan(scan)

  it('turns the scan back square to the plan axes and says so', () => {
    expect(r.walls.every(axisAligned)).toBe(true)
    expect(closed(r.walls)).toBe(true)
    expect(r.notes).toContain('Turned the scan by 20° so the walls line up with the plan.')
  })

  it('does not mirror the plan: RoomPlan z is plan y', () => {
    const poly = r.rooms[0].polygon
    const at = (x: number, y: number): Vec2 => [x + 0.56, y + 0.56]
    expect(pointInPoly(at(3, 1), poly)).toBe(false) // the notch, back right
    expect(pointInPoly(at(1, 1), poly)).toBe(true)
    expect(pointInPoly(at(3, 3), poly)).toBe(true)
    const [sofa, tv] = r.items
    expect(sofa.catalog).toBe('sofa_3')
    expect(sofa.position[0]).toBeCloseTo(1.01)
    expect(sofa.position[2]).toBeCloseTo(3.56)
    expect(sofa.rotationY).toBeCloseTo(Math.PI / 2, 3)
    expect(tv.catalog).toBe('tv_unit')
    expect(tv.rotationY).toBeCloseTo(-Math.PI / 2, 3)
    expect(r.rooms[0]).toMatchObject({ type: 'living', name: 'Living room' })
  })

  it('squares the plan to the main walls, not to an average with a slanted one', () => {
    const T = scene(10 * deg)
    const cut: Vec2[] = [[0, 0], [4, 0], [4, 2], [2, 4], [0, 4]] // one corner cut at 45°
    const walls = parseRoomPlan(T.room(cut, {})).walls
    expect(walls.filter(axisAligned)).toHaveLength(4)
    expect(closed(walls)).toBe(true)
  })

  it('can leave the scan as it was captured', () => {
    const raw = parseRoomPlan(scan, { align: false })
    expect(raw.walls.some(axisAligned)).toBe(false)
    expect(raw.notes.some((n) => n.startsWith('Turned'))).toBe(false)
  })

  it('reads row-major and nested matrices from other exporters the same way', () => {
    type M = { transform: number[] | number[][] }
    const rows = structuredClone(bedroom()) as unknown as { walls: M[]; objects: M[] }
    for (const w of rows.walls) w.transform = [0, 1, 2, 3].flatMap((i) => [0, 1, 2, 3].map((j) => (w.transform as number[])[j * 4 + i]))
    for (const o of rows.objects) o.transform = [0, 4, 8, 12].map((i) => (o.transform as number[]).slice(i, i + 4))
    const a = parseRoomPlan(rows), b = parseRoomPlan(bedroom())
    expect(a.walls).toEqual(b.walls)
    expect(a.items).toEqual(b.items)
  })
})

describe('parseRoomPlan: CapturedStructure', () => {
  // A kitchen (x 0..3) and a bathroom (x 3..5) scanned separately and merged: the shared wall at
  // x = 3 appears once at the top level, with the thickness RoomPlan estimated for it.
  const S = scene()
  const A: Vec2[] = [[0, 0], [3, 0], [3, 3], [0, 3]], B: Vec2[] = [[3, 0], [5, 0], [5, 3], [3, 3]]
  const shared = S.wall([3, 0], [3, 3], 2.5)
  shared.dimensions[2] = 0.2
  const right = S.wall([5, 0], [5, 3])
  const kitchen = [
    S.object('refrigerator', 0, [0.4, 0.35], [0.7, 1.8, 0.7]),
    S.object('stove', 0, [1.2, 0.3], [0.6, 0.9, 0.6]),
    S.object('sink', 0, [2, 0.3], [0.8, 0.9, 0.6]),
    S.object('storage', 0, [1.2, 0.2], [1.2, 0.7, 0.35], { StorageType: 'cabinet' }, 1.5), // wall cabinet
    S.object('storage', 0, [2.65, 0.3], [0.6, 0.9, 0.6], { StorageType: 'cabinet' }),
  ]
  const bathroom = [
    S.object('toilet', 180 * deg, [4.6, 2.65], [0.4, 0.8, 0.65]),
    S.object('bathtub', 0, [4.15, 0.375], [1.7, 0.55, 0.75]),
    S.object('sink', 180 * deg, [3.5, 2.75], [0.6, 0.85, 0.45]),
  ]
  const upstairs = { ...S.object('bed', 0, [1, 1], [1.4, 0.5, 2]), story: 1 }
  const structure = {
    identifier: uuid(), version: 2,
    walls: [S.wall([0, 0], [3, 0]), S.wall([3, 0], [5, 0]), right, S.wall([5, 3], [3, 3]), S.wall([3, 3], [0, 3]), S.wall([0, 3], [0, 0]), shared],
    doors: [S.opening({ door: { isOpen: true } }, shared, [3, 0], [3, 3], 1.5, 0.8, 2.04, 0, true)],
    windows: [S.opening({ window: {} }, right, [5, 0], [5, 3], 1.5, 0.6, 0.6, 1.4, false)],
    openings: [], floors: [S.floor(A), S.floor(B)],
    objects: [...kitchen, ...bathroom, upstairs],
    sections: [{ label: 'kitchen', center: [1.5, FLOOR, 1.5], story: 0 }, { label: 'unidentified', center: [4, FLOOR, 1.5], story: 0 }],
    rooms: [
      S.room(A, { objects: kitchen, sections: [{ label: 'kitchen', center: [1.5, FLOOR, 1.5], story: 0 }] }),
      S.room(B, { objects: bathroom, sections: [{ label: 'unidentified', center: [4, FLOOR, 1.5], story: 0 }] }),
    ],
  }
  const r = parseRoomPlan(structure)

  it('builds from the merged walls, keeping the shared one where it was scanned', () => {
    expect(r.walls).toHaveLength(7)
    expect(closed(r.walls)).toBe(true)
    const mid = r.walls[6]
    expect(mid.thickness).toBe(0.2)
    expect(mid.from).toEqual([3.56, 0.5]) // runs into the outer walls' centre lines
    expect(mid.to).toEqual([3.56, 3.62])
    expect(r.openings[0]).toMatchObject({ wall: mid.id, type: 'door', width: 0.8, sill: 0 })
    expect(r.openings[0].offset).toBeCloseTo(1.56)
    expect(r.openings[1]).toMatchObject({ wall: r.walls[2].id, type: 'window', sill: 1.4 })
  })

  it('makes a room per scan, named by its section label or else by its furniture', () => {
    expect(r.rooms.map((x) => [x.name, x.type, x.floor])).toEqual([['Kitchen', 'kitchen', 'tile'], ['Bathroom', 'bathroom', 'tile']])
  })

  it('picks fixtures by room: kitchen sink vs vanity, wall vs base cabinets', () => {
    expect(r.items.map((i) => i.catalog)).toEqual(['fridge', 'stove', 'sink_unit', 'kitchen_wall_120', 'kitchen_base', 'toilet', 'bathtub', 'vanity'])
    expect(r.items[3].scale[1]).toBe(1) // modelled at its mounting height already
    expect(r.items[5].rotationY).toBeCloseTo(Math.PI)
  })

  it('imports the lowest storey and says what it left out', () => {
    expect(r.notes[0]).toBe('Imported 7 walls, 1 door, 1 window, 8 objects')
    expect(r.notes).toContain('Several storeys: imported storey 0 only (1 element on other storeys left out).')
    const up = parseRoomPlan(structure, { story: 1 })
    expect(up.items.map((i) => i.catalog)).toEqual(['bed_double'])
    expect(up.walls).toHaveLength(0)
  })

  it('also takes a structure that only lists its rooms, numbering repeated names', () => {
    const T = scene()
    const bed = (x: number) => T.object('bed', 0, [x + 1, 1.1], [1.4, 0.5, 2])
    const r2 = parseRoomPlan({ rooms: [T.room(A, { objects: [bed(0)] }), T.room(B.map(([x, z]): Vec2 => [x + 0.2, z]), { objects: [bed(3.2)] })] })
    expect(r2.rooms.map((x) => x.name)).toEqual(['Bedroom', 'Bedroom 2'])
    expect(r2.walls).toHaveLength(8)
  })

  it('joins a wall and a door listed by both rooms into one thin wall with one door', () => {
    const T = scene()
    const a = T.room(A, {}), b = T.room(B, {})
    a.doors = [T.opening({ door: { isOpen: false } }, a.walls[1], [3, 0], [3, 3], 1.5, 0.8, 2.04, 0, true)] as never[]
    b.doors = [T.opening({ door: { isOpen: false } }, b.walls[3], [3, 3], [3, 0], 1.5, 0.8, 2.04, 0, true)] as never[]
    const r2 = parseRoomPlan({ rooms: [a, b] })
    expect(r2.walls).toHaveLength(7)
    expect(closed(r2.walls)).toBe(true)
    expect(r2.walls[1]).toMatchObject({ from: [3.56, 0.5], to: [3.56, 3.62] }) // in the middle, not pushed aside
    expect(r2.openings).toHaveLength(1)
    expect(r2.openings[0]).toMatchObject({ wall: r2.walls[1].id, offset: 1.56 })
  })

  it('prefers the merged structure when an app saves it next to its rooms', () => {
    const wrapped = { format: 'some-app', rooms: structure.rooms, structure }
    expect(parseRoomPlan(wrapped).walls).toEqual(r.walls)
  })
})

describe('parseRoomPlan: openings and curved walls', () => {
  const S = scene()
  const P: Vec2[] = [[0, 0], [6, 0], [6, 4], [0, 4]]
  const curve = { center: [0, 2.6], radius: 4, startAngle: { value: 228.6, unit: { converter: { coefficient: 1, constant: 0 }, symbol: '°' } }, endAngle: { value: 311.4, unit: { converter: { coefficient: 1, constant: 0 }, symbol: '°' } } }
  const walls = [S.wall(P[0], P[1]), S.wall(P[1], P[2]), S.wall(P[2], P[3], 2.5, { curve }), S.wall(P[3], P[0])]
  const r = parseRoomPlan(S.room(P, {
    walls,
    openings: [S.opening({ opening: {} }, walls[0], P[0], P[1], 1, 1, 2.1, 0, true)],
    doors: [S.opening({ door: { isOpen: false } }, walls[1], P[1], P[2], 2, 1.8, 2.1, 0, true)],
    windows: [
      S.opening({ window: {} }, walls[3], P[3], P[0], 2, 1.6, 2.1, 0.02, true), // glass to the floor
      S.opening({ window: {} }, walls[3], [3, 4], [3, 0], 2, 1, 1, 1, false), // mid-room: on no wall
    ],
  }))

  it('types passages, wide doors and floor-length windows', () => {
    expect(r.openings.map((o) => [o.wall, o.type])).toEqual([['rp_w2', 'french'], ['rp_w4', 'french'], ['rp_w1', 'hatch']])
    expect(r.openings[1].sill).toBe(0)
    expect(r.notes[0]).toBe('Imported 4 walls, 1 door, 1 window, 1 passage, 0 objects')
  })

  it('draws curved walls by their chord and reports what it could not place', () => {
    expect(r.walls[2].from).toEqual([6.62, 4.62])
    expect(r.notes).toContain('1 curved wall drawn straight, end to end.')
    expect(r.notes).toContain('1 door or window not on any wall left out.')
  })
})

describe('parseRoomPlan: furniture and room types', () => {
  const S = scene()
  const big: Vec2[] = [[0, 0], [8, 0], [8, 8], [0, 8]]
  const cases: [string, number[], object, string][] = [
    ['sofa', [2.3, 0.85, 0.95], {}, 'sofa_3'], ['sofa', [1.6, 0.85, 0.95], {}, 'sofa_2'], ['sofa', [1.3, 0.9, 0.9], { SofaType: 'singleSeat' }, 'armchair'],
    ['table', [1, 0.42, 0.55], {}, 'coffee_table'], ['table', [1.8, 0.75, 0.9], { TableType: 'dining' }, 'dining_table'],
    ['table', [1.2, 0.75, 1.2], { TableShapeType: 'circularElliptic' }, 'dining_table_round'], ['table', [0.4, 0.5, 0.4], {}, 'side_table'],
    ['table', [0.75, 0.9, 0.75], { TableType: 'dining', TableShapeType: 'rectangular' }, 'dining_table_round'],
    ['chair', [0.45, 0.9, 0.5], { ChairType: 'dining' }, 'dining_chair'], ['chair', [0.6, 1, 0.6], { ChairType: 'swivel' }, 'office_chair'],
    ['bed', [0.9, 0.5, 2], {}, 'bed_single'], ['bed', [1.4, 0.5, 2], {}, 'bed_double'], ['bed', [3, 0.5, 2], {}, 'bed_king'],
    ['storage', [1.8, 2.1, 0.6], { StorageType: 'cabinet' }, 'wardrobe_3'], ['storage', [0.8, 1.9, 0.3], { StorageType: 'shelf' }, 'bookshelf'],
    ['storage', [1, 0.8, 0.5], {}, 'dresser'], ['storage', [1.6, 0.8, 0.45], {}, 'sideboard'], ['storage', [0.5, 0.5, 0.4], {}, 'nightstand'],
    ['washerDryer', [0.6, 0.85, 0.6], {}, 'washer'], ['dishwasher', [0.6, 0.85, 0.6], {}, 'kitchen_base'], ['oven', [0.6, 0.9, 0.6], {}, 'stove'],
    ['television', [1.4, 0.8, 0.1], {}, 'tv_unit'],
  ]
  const objects = [...cases.map(([cat, dims, attrs], i) => S.object(cat, 0, [0.5 + (i % 7), 1 + Math.floor(i / 7) * 2], dims, attrs)),
    S.object('stairs', 0, [7, 7], [1, 2.6, 3])]
  const r = parseRoomPlan(S.room(big, { objects }))

  it('maps each RoomPlan category to the nearest catalog piece', () => {
    expect(r.items.map((i) => i.catalog)).toEqual(cases.map((c) => c[3]))
    expect(r.items.every((i) => CATALOG[i.catalog])).toBe(true)
    expect(r.notes[0]).toMatch(/22 objects \(1 skipped: stairs\)$/)
  })

  it('scales to the scanned size within 0.5–2×', () => {
    expect(r.items[12].scale).toEqual([1.67, 0.53, 1]) // 3 m bed on the 1.8 m king
    expect(r.items[6].scale[0]).toBe(0.89)
    const huge = parseRoomPlan(S.room(big, { objects: [S.object('table', 0, [4, 4], [5, 0.75, 0.1])] }))
    expect(huge.items[0].scale).toEqual([2, 1, 0.5])
  })

  const kind = (poly: Vec2[], objects: object[], sections: object[] = []) => {
    const room = parseRoomPlan(S.room(poly, { objects, sections })).rooms[0]
    return [room.type, room.name]
  }
  const small: Vec2[] = [[0, 0], [1.2, 0], [1.2, 1.5], [0, 1.5]]
  const sec = (label: string) => ({ label, center: [1, FLOOR, 1], story: 0 })

  it('guesses room types from furniture, RoomPlan labels first', () => {
    expect(kind(small, [S.object('toilet', 0, [0.6, 0.4], [0.4, 0.8, 0.65])])).toEqual(['wc', 'WC'])
    expect(kind(big, [S.object('washerDryer', 0, [1, 1], [0.6, 0.85, 0.6])])).toEqual(['laundry', 'Laundry'])
    expect(kind(big, [])).toEqual(['living', 'Living room'])
    expect(kind(big, [S.object('sofa', 0, [2, 1], [2, 0.8, 0.9])], [sec('bedroom')])).toEqual(['bedroom', 'Bedroom'])
    expect(kind(big, [], [sec('diningRoom'), sec('unidentified')])).toEqual(['living', 'Dining room'])
    expect(kind(big, [S.object('refrigerator', 0, [1, 1], [0.7, 1.8, 0.7]), S.object('sofa', 0, [4, 4], [2, 0.8, 0.9])],
      [sec('livingRoom'), sec('kitchen'), sec('diningRoom')])).toEqual(['kitchen', 'Living room / Kitchen / Dining room'])
  })
})

describe('robustness', () => {
  const junk: unknown[] = [null, undefined, 42, 'nope', '{"walls": 3}', {}, [], { walls: 'x' }, { walls: [null, 1, { transform: [1, 2, 3] }] },
    { rooms: [{}] }, { walls: [{ transform: Array(16).fill(Number.NaN), dimensions: [1, 2, 0] }] }, { levels: [{ walls: [{ from: [0, 0], to: [1, 0] }] }] }]

  it('never throws on junk and says why nothing came in', () => {
    for (const j of junk) {
      const r = parseRoomPlan(j)
      expect(r.walls).toEqual([])
      expect(r.items).toEqual([])
      expect(r.notes[0]).toMatch(/^Not a RoomPlan scan/)
      expect(isRoomPlan(j)).toBe(false)
    }
  })

  it('imports what it can read and counts the rest', () => {
    const scan = bedroom() as Record<string, unknown> & ReturnType<typeof bedroom>
    const r = parseRoomPlan({ ...scan, walls: [...scan.walls, { transform: 'x' }, { dimensions: [1, 2, 0] }], objects: [...scan.objects, 7, { category: { sofa: {} } }] })
    expect(r.walls).toHaveLength(4)
    expect(r.items).toHaveLength(2)
    expect(r.notes).toContain('4 unreadable elements skipped.')
  })

  it('copes with a scan of furniture only', () => {
    const S = scene()
    const r = parseRoomPlan({ objects: [S.object('sofa', 0, [3, 3], [2, 0.8, 0.9])] })
    expect(r.items[0].position).toEqual([0.5, 0, 0.5])
    expect(r.notes).toContain('The scan has no walls.')
  })

  it('recognises RoomPlan JSON, raw or wrapped by the app that saved it', () => {
    const room = bedroom()
    expect(isRoomPlan(room)).toBe(true)
    expect(isRoomPlan(JSON.stringify(room))).toBe(true)
    expect(isRoomPlan({ format: 'some-app', structure: { rooms: [room] } })).toBe(true)
    expect(isRoomPlan({ scans: [room, room] })).toBe(true)
    expect(parseRoomPlan({ format: 'some-app', capturedRoom: room }).walls).toHaveLength(4)
  })
})
