import { describe, expect, it } from 'vitest'
import { checkLevel, footprint, overlap } from './clearance'
import { blankPlan } from './blank'
import { CATALOG } from './catalog'
import type { Design, DesignItem, HousePlan } from './types'

const room = (): HousePlan => {
  const p = blankPlan('h', 'H')
  const l = p.levels[0]
  l.walls = [
    { id: 'n', from: [0, 0], to: [5, 0], thickness: 0.2, exterior: true },
    { id: 'e', from: [5, 0], to: [5, 4], thickness: 0.2, exterior: true },
    { id: 's', from: [5, 4], to: [0, 4], thickness: 0.2, exterior: true },
    { id: 'w', from: [0, 4], to: [0, 0], thickness: 0.2, exterior: true },
  ]
  l.openings = [{ id: 'door', wall: 's', type: 'door', offset: 1, width: 0.9, height: 2.04, sill: 0 },
    { id: 'win', wall: 'n', type: 'window', offset: 2.5, width: 1.2, height: 1.2, sill: 0.95 }]
  l.rooms = [{ id: 'r', name: 'R', type: 'living', polygon: [[0, 0], [5, 0], [5, 4], [0, 4]], floor: 'parquet', wallColor: '#fff', ceiling: true }]
  return p
}
const item = (id: string, catalog: string, x: number, z: number, rotationY = 0, y = 0): DesignItem => ({ id, catalog, level: 'rdc', position: [x, y, z], rotationY, scale: [1, 1, 1] })
const design = (items: DesignItem[]): Design => ({ version: 2, items, rooms: {}, scenes: {}, walls: {}, addedWalls: [], openings: {}, addedOpenings: [] })

describe('footprints', () => {
  it('turn with the piece', () => {
    const fp = footprint(item('a', 'sofa_3', 2, 2, Math.PI / 2), CATALOG.sofa_3)
    const xs = fp.map((p) => p[0]), zs = fp.map((p) => p[1])
    // 2.2 × 0.95 turned a quarter: 0.95 wide along x, 2.2 along z
    expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(0.95)
    expect(Math.max(...zs) - Math.min(...zs)).toBeCloseTo(2.2)
  })
  it('overlap only when they really do (rotated boxes included)', () => {
    const sq = (x: number, z: number, r = 0.5) => [[x - r, z - r], [x + r, z - r], [x + r, z + r], [x - r, z + r]] as [number, number][]
    expect(overlap(sq(0, 0), sq(0.9, 0))).toBe(true)
    expect(overlap(sq(0, 0), sq(1, 0))).toBe(false) // touching
    const diamond: [number, number][] = [[1.2, 0], [1.9, 0.7], [1.2, 1.4], [0.5, 0.7]]
    expect(overlap(sq(0, 0), diamond)).toBe(false) // bounding boxes overlap, shapes do not
  })
})

describe('layout check', () => {
  it('finds nothing wrong with a sensible room', () => {
    const d = design([item('sofa', 'sofa_3', 2.5, 0.575), item('table', 'coffee_table', 2.5, 1.8), item('rug', 'rug', 2.5, 1.5, Math.PI / 2)])
    expect(checkLevel(room(), d, 'rdc')).toEqual([])
  })
  it('flags two pieces in the same spot, once each', () => {
    const d = design([item('a', 'armchair', 3, 2), item('b', 'armchair', 3.4, 2)])
    expect(checkLevel(room(), d, 'rdc')).toEqual([{ item: 'a', kind: 'overlap', other: 'b' }, { item: 'b', kind: 'overlap', other: 'a' }])
  })
  it('lets chairs tuck under a table', () => {
    const d = design([item('t', 'dining_table', 2.5, 2), item('c', 'dining_chair', 2.5, 2.4, Math.PI)])
    expect(checkLevel(room(), d, 'rdc')).toEqual([])
  })
  it('lets wall cabinets hang over base units', () => {
    const d = design([item('base', 'kitchen_base', 4.6, 2, -Math.PI / 2), item('wall', 'kitchen_wall', 4.725, 2, -Math.PI / 2)])
    expect(checkLevel(room(), d, 'rdc')).toEqual([])
  })
  it('flags a piece through a wall and one in a door swing', () => {
    const d = design([item('w', 'wardrobe_2', 4.9, 2, -Math.PI / 2), item('d', 'armchair', 4, 3.4)])
    const issues = checkLevel(room(), d, 'rdc')
    expect(issues).toContainEqual({ item: 'w', kind: 'wall', other: 'e' })
    expect(issues).toContainEqual({ item: 'd', kind: 'door', other: 'door' })
  })
  it('ignores windows high enough to stand under', () => {
    const d = design([item('desk', 'desk', 2.5, 0.45)])
    expect(checkLevel(room(), d, 'rdc')).toEqual([])
  })
})

describe('the sample house', () => {
  it('is furnished without a single clash', async () => {
    const { samplePlan, sampleDesign } = await import('./sample')
    expect(checkLevel(samplePlan('s', 'S'), sampleDesign(), 'rdc')).toEqual([])
  })
  it('lists where a piece can rest: the floor and the tops under it', async () => {
    const { restingHeights } = await import('./clearance')
    const it = (id: string, catalog: string, x: number, y = 0) => ({ id, catalog, level: 'rdc', position: [x, y, 1] as [number, number, number], rotationY: 0, scale: [1, 1, 1] as [number, number, number] })
    const items = [it('v', 'plant', 1, 1.4), it('d', 'dresser', 1), it('far', 'dresser', 3)]
    expect(restingHeights(items[0], items, 0)).toEqual([0, 0.85])
  })
})
