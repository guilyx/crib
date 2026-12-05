import { describe, expect, it } from 'vitest'
import { BOX_TRIS, batchBoxes, idAtFace } from './merge'

describe('batchBoxes', () => {
  const boxes = [
    { id: 'w1', center: [0, 1, 0], size: [2, 2, 0.1], rotY: 0, color: 'white' },
    { id: 'w2', center: [3, 1, 0], size: [2, 2, 0.1], rotY: Math.PI / 2, color: 'blue' },
    { id: 'w3', center: [6, 1, 0], size: [2, 2, 0.1], rotY: 0, color: 'white' },
  ] as const
  const batches = batchBoxes(boxes.map((b) => ({ ...b })), (b) => b.color)

  it('groups by key into one geometry per key', () => {
    expect(batches.map((b) => b.key).sort()).toEqual(['blue', 'white'])
    const white = batches.find((b) => b.key === 'white')!
    expect(white.geometry.index!.count / 3).toBe(2 * BOX_TRIS)
    expect(white.ids).toEqual(['w1', 'w3'])
  })

  it('maps a hit triangle back to the box it came from', () => {
    const white = batches.find((b) => b.key === 'white')!
    expect(idAtFace(white.ids, 0)).toBe('w1')
    expect(idAtFace(white.ids, BOX_TRIS - 1)).toBe('w1')
    expect(idAtFace(white.ids, BOX_TRIS)).toBe('w3')
    expect(idAtFace(white.ids, undefined)).toBeNull()
  })

  it('places each box where its spec says', () => {
    const white = batches.find((b) => b.key === 'white')!
    const bb = white.geometry.boundingBox!
    expect(bb.min.x).toBeCloseTo(-1)
    expect(bb.max.x).toBeCloseTo(7)
    expect(bb.min.y).toBeCloseTo(0)
    expect(bb.max.y).toBeCloseTo(2)
  })
})
