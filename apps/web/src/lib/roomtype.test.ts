import { describe, expect, it } from 'vitest'
import { guessRoomTypes, typeFromLabel } from './roomtype'
import type { Level, Opening, Room, Vec2, Wall } from './types'

const rect = (id: string, x0: number, y0: number, x1: number, y1: number): Room =>
  ({ id, name: 'Pièce', type: 'living', polygon: [[x0, y0], [x1, y0], [x1, y1], [x0, y1]], floor: 'parquet', wallColor: '#fff', ceiling: true })
const wall = (id: string, from: Vec2, to: Vec2, exterior = false): Wall => ({ id, from, to, thickness: exterior ? 0.2 : 0.1, exterior })
const door = (id: string, w: string, offset: number, width = 0.8): Opening => ({ id, wall: w, type: 'door', offset, width, height: 2.05, sill: 0 })
const win = (id: string, w: string, offset: number, width = 1.2): Opening => ({ id, wall: w, type: 'window', offset, width, height: 1.2, sill: 0.9 })

// A 10 × 9 m flat. A corridor runs north from the front door between the bedrooms; the L-shaped
// living room fills the south and wraps round the kitchen.
//   y 0 ┌ bed1 ─┬ c ┬ bed2 ───────┐
//       │       │   │             │
//   3.4 │       │   ├ wc ┬ kitchen┤
//   3.6 ├ bath ─┤   │    │        │
//   5   ├───────┴───┴────┤        │
//   6.4 │ living         └────────┤
//   9   └─────────────────────────┘
const flat = (): Level => ({
  id: 'l0', name: 'Flat', elevation: 0, height: 2.6, slab: 0.2,
  rooms: [
    rect('bed1', 0, 0, 4, 3.6),
    rect('c', 4, 0, 5.2, 5),
    rect('bed2', 5.2, 0, 10, 3.4),
    rect('bath', 0, 3.6, 4, 5),
    rect('wc', 5.2, 3.4, 6.4, 5),
    rect('kit', 6.4, 3.4, 10, 6.4),
    { ...rect('liv', 0, 5, 10, 9), polygon: [[0, 5], [6.4, 5], [6.4, 6.4], [10, 6.4], [10, 9], [0, 9]] },
  ],
  walls: [
    wall('back', [0, 0], [10, 0], true), wall('east', [10, 0], [10, 9], true),
    wall('front', [10, 9], [0, 9], true), wall('west', [0, 9], [0, 0], true),
    wall('w_b1c', [4, 0], [4, 5]), wall('w_cb2', [5.2, 0], [5.2, 5]), wall('w_bath', [0, 3.6], [4, 3.6]),
    wall('w_row', [5.2, 3.4], [10, 3.4]), wall('w_wck', [6.4, 3.4], [6.4, 6.4]), wall('w_mid', [0, 5], [6.4, 5]), wall('w_kl', [6.4, 6.4], [10, 6.4]),
  ],
  openings: [
    { ...door('entry', 'back', 4.6, 0.9), exterior: true },
    win('o_b1', 'back', 2), win('o_b2', 'back', 7.6, 1.4), win('o_bath', 'west', 4.7, 0.6),
    win('o_l1', 'front', 8, 1.6), win('o_l2', 'front', 5, 1.6), win('o_l3', 'east', 7.7), win('o_k', 'east', 4.9),
    door('d_b1', 'w_b1c', 2.8), door('d_bath', 'w_b1c', 4.3, 0.7), door('d_b2', 'w_cb2', 1), door('d_wc', 'w_cb2', 4.2, 0.7),
    door('d_liv', 'w_mid', 4.6, 0.9), door('d_kit', 'w_kl', 1.6),
  ],
})

const types = (g: ReturnType<typeof guessRoomTypes>) => Object.fromEntries(Object.entries(g).map(([id, v]) => [id, v.type]))

describe('guessRoomTypes', () => {
  it('reads a traced flat', () => {
    const g = guessRoomTypes(flat())
    expect(types(g)).toEqual({ bed1: 'bedroom', c: 'corridor', bed2: 'bedroom', bath: 'bathroom', wc: 'wc', kit: 'kitchen', liv: 'living' })
    expect(g.liv.name).toBe('Living room')
    expect(g.kit.name).toBe('Kitchen')
    expect(g.c.name).toBe('Hall')
    expect(g.bed2.name).toBe('Bedroom 1') // the bigger one
    expect(g.bed1.name).toBe('Bedroom 2')
    for (const v of Object.values(g)) expect(v.confidence).toBeGreaterThan(0)
  })

  it('stays sensible with no openings at all', () => {
    const g = guessRoomTypes({ ...flat(), openings: [] })
    expect(types(g)).toEqual({ bed1: 'bedroom', c: 'corridor', bed2: 'bedroom', bath: 'bathroom', wc: 'wc', kit: 'kitchen', liv: 'living' })
    expect(g.liv.confidence).toBeLessThan(guessRoomTypes(flat()).liv.confidence)
  })

  it('takes exterior walls from the caller', () => {
    // nothing flagged exterior and no hint: walls with a room on one side only count as exterior
    const bare = { ...flat(), walls: flat().walls.map((w) => ({ ...w, exterior: false })) }
    expect(types(guessRoomTypes(bare))).toEqual(types(guessRoomTypes(flat())))
    // told only the front is exterior, the bedrooms lose their windows but stay bedrooms by size
    const g = guessRoomTypes(bare, { exteriorWallIds: new Set(['front']) })
    expect(g.liv.type).toBe('living')
    expect(g.bed1.confidence).toBeLessThan(guessRoomTypes(flat()).bed1.confidence)
  })

  it('makes a single room the living room', () => {
    const g = guessRoomTypes({ ...flat(), rooms: [rect('r', 0, 0, 4, 3)], walls: [], openings: [] })
    expect(g.r).toMatchObject({ type: 'living', name: 'Living room' })
  })

  it('is idempotent', () => {
    const level = flat()
    const g = guessRoomTypes(level)
    const typed = { ...level, rooms: level.rooms.map((r) => ({ ...r, type: g[r.id].type, name: g[r.id].name })) }
    expect(guessRoomTypes(typed)).toEqual(g)
  })

  it('finds stairs, garages and terraces', () => {
    const level: Level = {
      id: 'l', name: 'Ground', elevation: 0, height: 2.6, slab: 0.2,
      rooms: [rect('hall', 0, 0, 3, 4), rect('st', 3, 0, 4.2, 4), rect('gar', 4.2, 0, 10, 6), rect('ter', 0, 4, 4.2, 7)],
      walls: [wall('back', [0, 0], [10, 0], true), wall('e', [10, 0], [10, 6], true), wall('f', [10, 6], [4.2, 6], true),
        wall('g', [4.2, 0], [4.2, 6]), wall('h', [0, 4], [4.2, 4], true), wall('s', [3, 0], [3, 4])],
      openings: [{ ...door('gd', 'f', 2.9, 2.4), type: 'garage' }, door('d1', 'g', 2), door('d2', 's', 2), { ...door('d3', 'back', 1), exterior: true }],
      stairs: [{ id: 'f1', from: [3.6, 0.2], dir: [0, 1], width: 1, steps: 14, rise: 0.18, run: 0.25, z0: 0 }],
    }
    const g = guessRoomTypes(level)
    expect(g.st.type).toBe('stairs')
    expect(g.gar.type).toBe('garage')
    expect(g.ter.type).toBe('outdoor')
  })
})

describe('typeFromLabel', () => {
  it('reads French and English labels', () => {
    const cases: [string, string | null][] = [
      ['Séjour', 'living'], ['Salon', 'living'], ['Salle à manger', 'living'], ['Living', 'living'],
      ['Cuisine', 'kitchen'], ['Kitchen', 'kitchen'], ['Chambre 2', 'bedroom'], ['CH.1', 'bedroom'], ['Bed', 'bedroom'], ['Master bedroom', 'bedroom'],
      ['SdB', 'bathroom'], ["Salle d'eau", 'bathroom'], ['Salle de bains', 'bathroom'], ['Bath', 'bathroom'], ["Salle d'eau / WC", 'bathroom'],
      ['WC', 'wc'], ['Toilettes', 'wc'], ['Dégagement', 'corridor'], ['Entrée', 'corridor'], ["Hall d'entrée", 'corridor'], ['Hall', 'corridor'],
      ['Cellier', 'storage'], ['Closet', 'storage'], ['Placard', 'storage'], ['Buanderie', 'laundry'], ['Garage', 'garage'],
      ['Escalier', 'stairs'], ['Balcon', 'outdoor'], ['Terrasse', 'outdoor'], ['Pièce 3', null], ['', null],
    ]
    for (const [text, type] of cases) expect([text, typeFromLabel(text)]).toEqual([text, type])
  })

  it('reads back the names guessRoomTypes gives', () => {
    for (const g of Object.values(guessRoomTypes(flat()))) expect(typeFromLabel(g.name)).toBe(g.type)
    expect(typeFromLabel('Terrace')).toBe('outdoor')
    expect(typeFromLabel('Storage')).toBe('storage')
    expect(typeFromLabel('Stairs')).toBe('stairs')
  })
})

describe('two big rooms', () => {
  it('a two-room flat of equal halves has a living room and a bedroom, not two living rooms', () => {
    const lv: Level = {
      id: 'l', name: 'x', elevation: 0, height: 2.6, slab: 0.2,
      rooms: [rect('a', 0, 0, 5, 7), rect('b', 5, 0, 10, 7)],
      walls: [wall('n', [0, 0], [10, 0], true), wall('e', [10, 0], [10, 7], true), wall('s', [10, 7], [0, 7], true), wall('w', [0, 7], [0, 0], true), wall('m', [5, 0], [5, 7])],
      openings: [door('d', 'm', 3.5, 0.9)],
    }
    const g = guessRoomTypes(lv)
    expect([g.a.type, g.b.type].sort()).toEqual(['bedroom', 'living'])
  })
})
