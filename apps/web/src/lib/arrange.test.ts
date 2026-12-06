import { describe, expect, it } from 'vitest'
import { align, bounds, distribute, nudge, rotateGroup, within } from './arrange'
import type { DesignItem } from './types'

// nightstand: 0.45 wide, 0.4 deep
const item = (id: string, x: number, z: number, rotationY = 0, catalog = 'nightstand'): DesignItem =>
  ({ id, catalog, level: 'l', position: [x, 0, z], rotationY, scale: [1, 1, 1] })
const apply = (items: DesignItem[], p: Record<string, Partial<DesignItem>>) => items.map((i) => ({ ...i, ...p[i.id] }))

describe('arranging several pieces', () => {
  it('nudges every piece by the same step', () => {
    const p = nudge([item('a', 1, 1), item('b', 2, 3)], 0.05, -0.1)
    expect(p.a.position).toEqual([1.05, 0, 0.9])
    expect(p.b.position).toEqual([2.05, 0, 2.9])
  })

  it('turns a group about its centre, keeping the layout', () => {
    const items = [item('a', 0, 0), item('b', 2, 0)]
    const turned = apply(items, rotateGroup(items, Math.PI / 2))
    // the pair swings from lying along x to lying along z, about (1, 0)
    expect(turned[0].position[0]).toBeCloseTo(1)
    expect(turned[1].position[0]).toBeCloseTo(1)
    expect(Math.abs(turned[0].position[2] - turned[1].position[2])).toBeCloseTo(2)
    expect(turned[0].rotationY).toBeCloseTo(Math.PI / 2)
    // four quarter turns bring everything back
    let t = items
    for (let i = 0; i < 4; i++) t = apply(t, rotateGroup(t, Math.PI / 2))
    t.forEach((x, i) => { expect(x.position[0]).toBeCloseTo(items[i].position[0]); expect(x.position[2]).toBeCloseTo(items[i].position[2]); expect(x.rotationY).toBeCloseTo(0) })
  })

  it('measures a turned piece by its real outline', () => {
    const b = bounds(item('a', 0, 0, Math.PI / 2))
    expect(b.max[0] - b.min[0]).toBeCloseTo(0.4) // depth now runs along x
    expect(b.max[1] - b.min[1]).toBeCloseTo(0.45)
  })

  it('aligns edges and centres', () => {
    const items = [item('a', 1, 0), item('b', 3, 2), item('c', 2, 5, Math.PI / 2)]
    const left = apply(items, align(items, 0, 'start')).map(bounds)
    left.forEach((b) => expect(b.min[0]).toBeCloseTo(1 - 0.225))
    const right = apply(items, align(items, 0, 'end')).map(bounds)
    right.forEach((b) => expect(b.max[0]).toBeCloseTo(3 + 0.225))
    const mid = apply(items, align(items, 1, 'center'))
    mid.forEach((x) => expect(x.position[2]).toBeCloseTo((-0.2 + 5.225) / 2)) // centre of the outlines' span
    // only the chosen axis moves
    expect(apply(items, align(items, 0, 'start')).map((x) => x.position[2])).toEqual([0, 2, 5])
  })

  it('spaces pieces evenly between the outer two', () => {
    const items = [item('a', 0, 0), item('b', 0.6, 0), item('c', 4, 0)]
    const out = apply(items, distribute(items, 0)).map(bounds).sort((a, b) => a.min[0] - b.min[0])
    const gaps = [out[1].min[0] - out[0].max[0], out[2].min[0] - out[1].max[0]]
    expect(gaps[0]).toBeCloseTo(gaps[1])
    expect(out[0].min[0]).toBeCloseTo(-0.225)
    expect(out[2].max[0]).toBeCloseTo(4.225)
  })

  it('box-selects by centre', () => {
    const items = [item('a', 1, 1), item('b', 3, 3), item('c', 5, 1)]
    expect(within(items, [4, 0], [0, 4])).toEqual(['a', 'b'])
  })
})
