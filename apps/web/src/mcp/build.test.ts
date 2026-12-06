import { describe, expect, it } from 'vitest'
import type { Opening, Room, Wall } from '../lib/types'
import { openingSpot, rect, sideEdge, wallsFor } from './build'

let n = 0
const id = () => `w${++n}`
const room = (polygon: Room['polygon'], name = 'Room'): Room => ({ id: 'r', name, type: 'living', polygon, floor: 'parquet', wallColor: '#fff', ceiling: true })
const len = (w: Wall) => Math.hypot(w.to[0] - w.from[0], w.to[1] - w.from[1])

describe('wallsFor', () => {
  it('walls a lone room all round, outside walls', () => {
    const { add, inner } = wallsFor(rect(0, 0, 4, 3), [], id)
    expect(add.map(len)).toEqual([4, 3, 4, 3])
    expect(add.every((w) => w.exterior && w.thickness === 0.2)).toBe(true)
    expect(inner).toEqual([])
  })

  it('shares the wall with the room next door, which becomes an inside wall', () => {
    const first = wallsFor(rect(0, 0, 4, 3), [], id).add
    const east = first.find((w) => w.from[0] === 4 && w.to[0] === 4)!
    const { add, inner } = wallsFor(rect(4, 0, 3, 3), first, id)
    expect(add).toHaveLength(3)
    expect(add.some((w) => w.from[0] === 4 && w.to[0] === 4)).toBe(false)
    expect(inner).toEqual([east.id])
  })

  it('walls only the stretch a longer neighbour leaves open', () => {
    const first = wallsFor(rect(0, 0, 4, 3), [], id).add
    const { add } = wallsFor(rect(4, 0, 3, 5), first, id)
    const west = add.filter((w) => w.from[0] === 4 && w.to[0] === 4)
    expect(west).toHaveLength(1)
    expect([west[0].from[1], west[0].to[1]].sort()).toEqual([3, 5])
  })

  it('takes a wall drawn on the room face (half a thickness off the outline) as standing', () => {
    const face: Wall = { id: 'f', from: [0, -0.1], to: [4, -0.1], thickness: 0.2, exterior: true }
    expect(wallsFor(rect(0, 0, 4, 3), [face], id).add).toHaveLength(3)
  })
})

describe('sideEdge', () => {
  it('finds each side whichever way the outline turns', () => {
    const cw = room(rect(0, 0, 4, 3)), ccw = room([...rect(0, 0, 4, 3)].reverse())
    for (const r of [cw, ccw]) {
      expect(sideEdge(r, 'north')!.every(([, y]) => y === 0)).toBe(true)
      expect(sideEdge(r, 'south')!.every(([, y]) => y === 3)).toBe(true)
      expect(sideEdge(r, 'east')!.every(([x]) => x === 4)).toBe(true)
      expect(sideEdge(r, 'west')!.every(([x]) => x === 0)).toBe(true)
    }
  })

  it('takes the longest edge facing that way in an L-shaped room', () => {
    const L = room([[0, 0], [6, 0], [6, 2], [4, 2], [4, 5], [0, 5]])
    const [a, b] = sideEdge(L, 'south')!
    expect(a[1]).toBe(5)
    expect(Math.abs(a[0] - b[0])).toBe(4)
  })
})

describe('openingSpot', () => {
  const r = room(rect(0, 0, 4, 3), 'Kitchen'), walls = wallsFor(r.polygon, [], id).add
  const point = (s: { wall: Wall; offset: number }) => {
    const { from, to } = s.wall, L = len(s.wall)
    return [from[0] + ((to[0] - from[0]) * s.offset) / L, from[1] + ((to[1] - from[1]) * s.offset) / L]
  }

  it('puts it in the middle of the side', () => {
    const s = openingSpot(r, 'south', 0.5, 0.83, walls, [])
    if (typeof s === 'string') throw new Error(s)
    expect(point(s)).toEqual([2, 3])
  })

  it('counts position from the west end, whichever way the wall runs, clear of the corner', () => {
    const s = openingSpot(r, 'south', 0, 0.8, walls, [])
    if (typeof s === 'string') throw new Error(s)
    expect(point(s)[0]).toBeCloseTo(0.45)
    const e = openingSpot(r, 'east', 1, 0.8, walls, [])
    if (typeof e === 'string') throw new Error(e)
    expect(point(e)[1]).toBeCloseTo(3 - 0.45)
  })

  it('says why when it does not fit', () => {
    const s = openingSpot(r, 'south', 0.5, 0.83, walls, []) as { wall: Wall; offset: number }
    const there: Opening = { id: 'd1', wall: s.wall.id, type: 'door', offset: s.offset, width: 0.83, height: 2, sill: 0 }
    expect(openingSpot(r, 'south', 0.5, 1.2, walls, [there])).toMatch(/overlap door d1/)
    expect(openingSpot(r, 'east', 0.5, 3, walls, [])).toMatch(/too short/)
    expect(openingSpot(r, 'north', 0.5, 1, [], [])).toMatch(/no wall on the north side of Kitchen/)
  })
})
