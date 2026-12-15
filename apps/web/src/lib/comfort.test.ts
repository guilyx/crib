import { describe, expect, it } from 'vitest'
import { adviseLevel } from './comfort'
import type { Design, DesignItem, HousePlan } from './types'

// a 4 × 4 m room with a door in the middle of its north and south walls
const plan = {
  id: 'p', name: 'P', units: 'm', footprint: { width: 4, depth: 4 }, site: { groundZ: 0, drivewayZ: 0, driveway: [], lot: [] },
  roof: { type: 'gable', ridgeAxis: 'x', pitch: 0.5, eave: 3, overhang: 0.3 }, photos: {}, drawings: [],
  levels: [{
    id: 'l', name: 'L', elevation: 0, height: 2.5, slab: 0.2,
    rooms: [{ id: 'r', name: 'Room', type: 'living', polygon: [[0, 0], [4, 0], [4, 4], [0, 4]], floor: 'parquet', wallColor: '#fff', ceiling: true }],
    walls: [
      { id: 'n', from: [0, 0], to: [4, 0], thickness: 0.2, exterior: true }, { id: 's', from: [0, 4], to: [4, 4], thickness: 0.2, exterior: true },
      { id: 'w', from: [0, 0], to: [0, 4], thickness: 0.2, exterior: true }, { id: 'e', from: [4, 0], to: [4, 4], thickness: 0.2, exterior: true },
    ],
    openings: [
      { id: 'd1', wall: 'n', type: 'door', offset: 2, width: 0.9, height: 2.1, sill: 0 },
      { id: 'd2', wall: 's', type: 'door', offset: 2, width: 0.9, height: 2.1, sill: 0 },
    ],
  }],
} as unknown as HousePlan
const item = (id: string, catalog: string, x: number, z: number, rotationY = 0, extra: Partial<DesignItem> = {}): DesignItem =>
  ({ id, catalog, level: 'l', position: [x, 0, z], rotationY, scale: [1, 1, 1], ...extra })
const design = (...items: DesignItem[]): Design => ({ version: 2, items, rooms: {}, scenes: {}, walls: {}, addedWalls: [], openings: {}, addedOpenings: [] })
const kinds = (d: Design) => adviseLevel(plan, d, 'l').map((i) => `${i.kind}:${i.item}`)

describe('comfort', () => {
  it('says nothing about a room with its furniture along the walls', () => {
    expect(kinds(design(item('a', 'bookshelf', 0.25, 2, Math.PI / 2), item('b', 'console', 3.7, 2, -Math.PI / 2)))).toEqual([])
  })
  it('blames the piece that pinches the way between two doors', () => {
    // two 1.6 m sets end to end across the room leave 40 cm by each side wall
    const d = design(item('a', 'tv_unit', 1.2, 2), item('b', 'tv_unit', 2.8, 2))
    const got = adviseLevel(plan, d, 'l').filter((i) => i.kind === 'walkway')
    expect(got).toHaveLength(1)
    expect(got[0].value).toBeLessThan(0.6)
    // a hidden piece is not in the way
    expect(kinds(design(item('a', 'tv_unit', 1.2, 2), item('b', 'tv_unit', 2.8, 2, 0, { hidden: true }))).filter((k) => k.startsWith('walkway'))).toEqual([])
  })
  it('wants room in front of a wardrobe, and none in front of a bookshelf', () => {
    // wardrobe against the west wall facing east, something 30 cm in front of it
    const wardrobe = item('w', 'wardrobe_2', 0.4, 2, Math.PI / 2)
    expect(kinds(design(wardrobe, item('x', 'bookshelf', 1.15, 2, Math.PI / 2)))).toContain('front:w')
    expect(kinds(design(wardrobe, item('x', 'bookshelf', 2.6, 2, Math.PI / 2)))).not.toContain('front:w')
    expect(kinds(design(item('w', 'bookshelf', 0.4, 2, Math.PI / 2), item('x', 'console', 0.9, 2, Math.PI / 2))).filter((k) => k.startsWith('front'))).toEqual([])
  })
  it('measures the sofa against the TV', () => {
    expect(kinds(design(item('tv', 'tv_unit', 0.3, 2, Math.PI / 2), item('s', 'sofa_3', 1.3, 2, -Math.PI / 2)))).toContain('tv:tv') // 1 m from a 55"
    expect(kinds(design(item('tv', 'tv_unit', 0.3, 2, Math.PI / 2), item('s', 'sofa_3', 3.4, 2, -Math.PI / 2))).filter((k) => k.startsWith('tv'))).toEqual([])
  })
})
