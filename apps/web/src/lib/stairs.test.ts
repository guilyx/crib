import { describe, expect, it } from 'vitest'
import { comfortable, drawStair, stairwell } from './stairs'
import { blankPlan } from './blank'
import { polyArea } from './geometry'

const level = { ...blankPlan('h', 'H').levels[0], height: 2.5, slab: 0.2 }

describe('drawing stairs', () => {
  it('climbs exactly one storey in risers of 18 cm or less', () => {
    const s = drawStair([1, 1], [1, 4.75], level)!
    expect(s.steps).toBe(15)
    expect(s.rise * s.steps).toBeCloseTo(2.7)
    expect(s.rise).toBeLessThanOrEqual(0.18 + 1e-12)
    expect(s.dir).toEqual([0, 1])
    expect(s.run).toBeCloseTo(0.25)
    expect(comfortable(s)).toBe(true)
  })
  it('flags a flight squeezed into too little floor', () => {
    expect(comfortable(drawStair([0, 0], [2, 0], level)!)).toBe(false)
  })
  it('refuses a click instead of a drag', () => {
    expect(drawStair([1, 1], [1.2, 1.1], level)).toBeNull()
  })
  it('cuts the floor above where headroom runs out, through to the top', () => {
    const s = drawStair([0, 0], [3.75, 0], level)!
    const hole = stairwell(s, level)
    const xs = hole.map((p) => p[0])
    // tread n is at 0.18 n; 2.5 − 0.18 n < 2 from n = 3, which starts at x = 2 × 0.25
    expect(Math.min(...xs)).toBeCloseTo(0.5)
    expect(Math.max(...xs)).toBeCloseTo(3.8)
    expect(polyArea(hole)).toBeCloseTo((3.8 - 0.5) * 1.0, 2)
  })
})
