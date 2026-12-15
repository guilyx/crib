import { describe, expect, it } from 'vitest'
import { daylight, roomSun, sunVector } from './sun'

const box = (window: 'north' | 'south') => ({
  rooms: [{ id: 'r', name: 'Room', type: 'living' as const, polygon: [[0, 0], [4, 0], [4, 4], [0, 4]] as [number, number][], floor: 'parquet' as const, wallColor: '#fff', ceiling: true }],
  walls: [
    { id: 'n', from: [0, 0] as [number, number], to: [4, 0] as [number, number], thickness: 0.2, exterior: true },
    { id: 's', from: [0, 4] as [number, number], to: [4, 4] as [number, number], thickness: 0.2, exterior: true },
  ],
  openings: [{ id: 'o', wall: window === 'north' ? 'n' : 's', type: 'window' as const, offset: 2, width: 1.2, height: 1.2, sill: 0.9 }],
})

describe('sun', () => {
  it('is in the south at noon, east in the morning, and down at midnight (northern latitude, plan top = north)', () => {
    const noon = sunVector(0.5, 6)
    expect(noon[1]).toBeGreaterThan(0.9)   // 45°N in June: about 68° up
    expect(noon[2]).toBeGreaterThan(0)     // +z is the bottom of the plan: south
    expect(sunVector(0.3, 6)[0]).toBeGreaterThan(0.5) // east
    expect(sunVector(0, 6)[1]).toBeLessThan(0)
    expect(daylight(0, 6)).toBe(0)
    expect(daylight(0.5, 6)).toBe(1)
  })
  it('is lower in winter than in summer', () => {
    expect(sunVector(0.5, 12)[1]).toBeLessThan(sunVector(0.5, 6)[1] - 0.4)
  })
  it('turns with the plan: top of the plan facing east puts the noon sun on the right', () => {
    expect(sunVector(0.5, 3, { north: 90, latitude: 45 })[0]).toBeGreaterThan(0.5)
  })
  it('gives a south window winter sun and a north window none', () => {
    const south = roomSun(box('south'), 12)
    expect(south).toHaveLength(1)
    expect(south[0].hours).toBeGreaterThan(6)
    expect(roomSun(box('north'), 12)).toHaveLength(0)
    // turn the home half round and the north window is the sunny one
    expect(roomSun(box('north'), 12, { north: 180, latitude: 45 })).toHaveLength(1)
  })
})
