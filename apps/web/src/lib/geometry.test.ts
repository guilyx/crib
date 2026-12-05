import { describe, expect, it } from 'vitest'
import { levelFrame } from './geometry'
import type { HousePlan, Level } from './types'

const level = (walls: [number, number, number, number][]): Level => ({
  id: 'l0', name: 'Ground floor', elevation: 0, height: 2.5, slab: 0.2, rooms: [], openings: [],
  walls: walls.map(([x0, y0, x1, y1], i) => ({ id: `w${i}`, from: [x0, y0], to: [x1, y1], thickness: 0.2, exterior: true })),
})
const plan = { footprint: { width: 12, depth: 9 } } as HousePlan

describe('levelFrame', () => {
  it('centres on what is drawn, not on the default footprint', () => {
    // a 20 × 10 m house drawn away from the origin
    const f = levelFrame(plan, level([[30, 40, 50, 40], [50, 40, 50, 50], [50, 50, 30, 50], [30, 50, 30, 40]]))
    expect(f.center).toEqual([40, 45])
    expect(f.radius).toBeCloseTo(Math.hypot(20, 10) / 2)
  })
  it('falls back to the footprint on an empty level', () => {
    const f = levelFrame(plan, level([]))
    expect(f.center).toEqual([6, 4.5])
    expect(f.radius).toBeCloseTo(7.5)
  })
})
