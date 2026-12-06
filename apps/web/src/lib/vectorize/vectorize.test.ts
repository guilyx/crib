import { describe, expect, it } from 'vitest'
import type { Room, Wall } from '../types'
import { approxPolyDP, components, open, traceOuter } from './image'
import { toGray, vectorize } from './vectorize'

const PX = 0.01 // metres per pixel: 1 px = 1 cm

/** An ink rectangle in pixels, [x0, y0, x1, y1), on the drawing before any rotation. */
type Rect = [number, number, number, number]

/** Paint ink rectangles onto white paper, optionally turned `deg` about the image centre. Each pixel
 *  is sampled 3×3, so rotated edges come out grey as in a real export. */
function paint(w: number, h: number, rects: Rect[], deg = 0): Uint8Array {
  const out = new Uint8Array(w * h).fill(255)
  const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a), cx = w / 2, cy = h / 2
  for (const [x0, y0, x1, y1] of rects) {
    const corners = [[x0, y0], [x1, y0], [x0, y1], [x1, y1]].map(([x, y]) => [cx + (x - cx) * c - (y - cy) * s, cy + (x - cx) * s + (y - cy) * c])
    const xs = corners.map((p) => p[0]), ys = corners.map((p) => p[1])
    for (let y = Math.max(0, Math.floor(Math.min(...ys))); y < Math.min(h, Math.ceil(Math.max(...ys))); y++) {
      for (let x = Math.max(0, Math.floor(Math.min(...xs))); x < Math.min(w, Math.ceil(Math.max(...xs))); x++) {
        let cover = 0
        for (let k = 0; k < 9; k++) {
          const px = x + ((k % 3) + 0.5) / 3 - cx, py = y + (Math.floor(k / 3) + 0.5) / 3 - cy
          const u = cx + px * c + py * s, v = cy - px * s + py * c // back onto the unrotated drawing
          if (u >= x0 && u < x1 && v >= y0 && v < y1) cover++
        }
        if (cover) out[y * w + x] = Math.min(out[y * w + x], Math.round(255 * (1 - cover / 9)))
      }
    }
  }
  return out
}

/** A wall `t` px thick along the centreline (x0, y0)–(x1, y1), squared off past its ends like cv2.line's caps. */
function wall(x0: number, y0: number, x1: number, y1: number, t: number): Rect {
  const r = t / 2
  return [Math.min(x0, x1) - r, Math.min(y0, y1) - r, Math.max(x0, x1) + r, Math.max(y0, y1) + r]
}

/** Text-like clutter: "8"-shaped glyphs of 2 px strokes, 10 px apart. */
function text(x: number, y: number, n: number): Rect[] {
  return Array.from({ length: n }, (_, i) => x + 10 * i).flatMap((gx): Rect[] => [
    [gx, y, gx + 7, y + 2], [gx, y + 5, gx + 7, y + 7], [gx, y + 9, gx + 7, y + 11], [gx, y, gx + 2, y + 11], [gx + 5, y, gx + 7, y + 11],
  ])
}

/** An 8 x 6 m two-room flat: 20 cm outer walls, a 10 cm partition at x = 5 m with a 90 cm doorway
 *  centred 4 m down the drawing (the backend's test drawing). */
const FLAT: Rect[] = [
  wall(100, 100, 900, 100, 20), wall(100, 700, 900, 700, 20), wall(100, 100, 100, 700, 20), wall(900, 100, 900, 700, 20),
  [495, 100, 505, 355], [495, 445, 505, 700],
]

/** What a real drawing adds: dimension lines with ticks and figures, room names, furniture outlines. */
const CLUTTER: Rect[] = [
  [100, 760, 900, 761], [100, 750, 101, 771], [500, 750, 501, 771], [899, 750, 900, 771], ...text(470, 735, 4),
  [40, 100, 41, 700], ...text(20, 390, 3),
  ...text(230, 300, 7), ...text(640, 500, 5),
  [180, 180, 340, 181], [180, 380, 340, 381], [180, 180, 181, 381], [339, 180, 340, 381], // a bed
  [600, 560, 760, 561], [600, 640, 760, 641], [600, 560, 601, 641], [759, 560, 760, 641], // a sofa
]

const area = (r: Room) => Math.abs(r.polygon.reduce((s, [x, y], i) => {
  const [u, v] = r.polygon[(i + 1) % r.polygon.length]
  return s + x * v - u * y
}, 0)) / 2
const length = (w: Wall) => Math.hypot(w.to[0] - w.from[0], w.to[1] - w.from[1])

function read(rects: Rect[], w = 1000, h = 800, deg = 0) {
  return vectorize(paint(w, h, rects, deg), w, h, { metresPerPx: PX })
}

describe('vectorize', () => {
  it('reads the walls, rooms and doorway of a two-room flat', () => {
    const res = read(FLAT)
    expect(res.walls).toHaveLength(5)
    for (const w of res.walls) expect(length(w)).toBeGreaterThan(0)
    expect(res.rooms).toHaveLength(2)
    expect(res.rooms.map((r) => r.name)).toEqual(['Room 1', 'Room 2'])
    expect(res.rooms[0]).toMatchObject({ type: 'living', floor: 'parquet', wallColor: '#efeae2', ceiling: true })
    // outlines are snapped to the wall centrelines: 4 x 6 m each
    for (const r of res.rooms) expect(Math.abs(area(r) - 24) / 24).toBeLessThan(0.05)

    expect(res.openings).toHaveLength(1)
    const door = res.openings[0], host = res.walls.find((w) => w.id === door.wall)!
    expect(door).toMatchObject({ type: 'door', height: 2.04, sill: 0 })
    expect(Math.abs(door.width - 0.9)).toBeLessThanOrEqual(0.05)
    expect(door.offset).toBeGreaterThan(0)
    expect(door.offset).toBeLessThan(length(host))
    expect(Math.abs(Math.min(host.from[1], host.to[1]) + door.offset - 4.0)).toBeLessThan(0.05)
    expect(res.notes).toEqual(['5 walls, 2 rooms, 1 openings'])
  })

  it('flags the envelope as exterior and the partition as interior', () => {
    const res = read(FLAT)
    const inner = res.walls.filter((w) => !w.exterior)
    expect(inner).toHaveLength(1)
    expect(inner[0].thickness).toBeCloseTo(0.1, 2)
    expect(inner[0].from[0]).toBeCloseTo(5, 2)
    for (const w of res.walls.filter((w) => w.exterior)) expect(w.thickness).toBeCloseTo(0.2, 2)
  })

  it('ignores dimension lines, text and furniture', () => {
    const clean = read(FLAT), busy = read([...FLAT, ...CLUTTER])
    const key = (w: Wall) => [...w.from, ...w.to, w.thickness].join()
    expect(busy.walls.map(key)).toEqual(clean.walls.map(key))
    expect(busy.rooms.map(area)).toEqual(clean.rooms.map(area))
    expect(busy.openings.map((o) => [o.width, o.offset])).toEqual(clean.openings.map((o) => [o.width, o.offset]))
  })

  it('squares up a drawing photographed 3° off and maps the result back onto it', () => {
    const res = read(FLAT, 1000, 800, 3)
    expect(res.notes[0]).toMatch(/deskewed \+3\.0\d°/)
    expect(res.rooms).toHaveLength(2)
    for (const r of res.rooms) expect(Math.abs(area(r) - 24) / 24).toBeLessThan(0.05)
    const doors = res.openings.filter((o) => o.type === 'door')
    expect(doors).toHaveLength(1)
    expect(Math.abs(doors[0].width - 0.9)).toBeLessThanOrEqual(0.05)
    // the partition lands where the turned drawing has it: (5, 1) and (5, 7) turned 3° about (5, 4)
    const a = (3 * Math.PI) / 180, turn = (x: number, y: number) => [5 + (x - 5) * Math.cos(a) - (y - 4) * Math.sin(a), 4 + (x - 5) * Math.sin(a) + (y - 4) * Math.cos(a)]
    const part = res.walls.find((w) => !w.exterior)!
    const ends = [part.from, part.to].sort((p, q) => p[1] - q[1])
    for (const [got, want] of [[ends[0], turn(5, 1)], [ends[1], turn(5, 7)]]) {
      expect(Math.hypot(got[0] - want[0], got[1] - want[1])).toBeLessThan(0.05)
    }
  })

  it('places the result at the drawing origin', () => {
    const res = vectorize(paint(1000, 800, FLAT), 1000, 800, { metresPerPx: PX, origin: [10, -2] })
    const xs = res.walls.flatMap((w) => [w.from[0], w.to[0]]), ys = res.walls.flatMap((w) => [w.from[1], w.to[1]])
    expect(Math.min(...xs)).toBeCloseTo(11, 2)
    expect(Math.min(...ys)).toBeCloseTo(-1, 2)
  })

  it('says so when there is nothing to read', () => {
    const res = vectorize(new Uint8Array(400 * 300).fill(255), 400, 300, { metresPerPx: PX })
    expect(res).toEqual({ walls: [], rooms: [], openings: [], notes: ['no walls found — check the scale, or the drawing may be too faint'] })
    expect(() => vectorize(new Uint8Array(4), 2, 2, { metresPerPx: 0 })).toThrow()
  })

  it('reads a 2400 x 1800 plan in well under a second and a half', () => {
    // 20 x 14 m, four rooms by two, ten 90 cm doors in the partitions, plus text and dimension lines
    const rects: Rect[] = [wall(200, 200, 2200, 200, 25), wall(200, 1600, 2200, 1600, 25), wall(200, 200, 200, 1600, 25), wall(2200, 200, 2200, 1600, 25)]
    for (const x of [700, 1200, 1700]) rects.push([x - 5, 200, x + 5, 500], [x - 5, 590, x + 5, 1300], [x - 5, 1390, x + 5, 1600])
    for (const x0 of [200, 700, 1200, 1700]) rects.push([x0, 895, x0 + 150, 905], [x0 + 240, 895, x0 + 500, 905])
    rects.push([200, 1700, 2200, 1701], [100, 200, 101, 1600])
    for (let i = 0; i < 16; i++) rects.push(...text(260 + (i % 4) * 500, 400 + Math.floor(i / 4) * 300, 6))
    const gray = paint(2400, 1800, rects)
    vectorize(gray, 2400, 1800, { metresPerPx: PX }) // warm the JIT, as a second plan would
    const t = performance.now()
    const res = vectorize(gray, 2400, 1800, { metresPerPx: PX })
    expect(performance.now() - t).toBeLessThan(1500)
    expect(res.rooms).toHaveLength(8)
    for (const r of res.rooms) expect(Math.abs(area(r) - 35) / 35).toBeLessThan(0.05)
    expect(res.openings.filter((o) => o.type === 'door' && Math.abs(o.width - 0.9) <= 0.05)).toHaveLength(10)
  })
})

describe('toGray', () => {
  it('flattens transparency onto white paper', () => {
    const rgba = new Uint8ClampedArray([0, 0, 0, 255, 0, 0, 0, 0, 0, 0, 0, 128, 255, 0, 0, 255])
    expect(Array.from(toGray(rgba, 4, 1))).toEqual([0, 255, 126, 76]) // float32 maths truncated, as the backend does
  })
})

describe('image primitives', () => {
  it('labels components in OpenCV order with their boxes and areas', () => {
    const img = { w: 8, h: 4, data: new Uint8Array(32) }
    for (const i of [1, 2, 9, 10, 6, 14, 22, 30]) img.data[i] = 255
    const { n, stats } = components(img, 8)
    expect(n).toBe(3)
    expect(Array.from(stats.slice(5))).toEqual([1, 0, 2, 2, 4, 6, 0, 1, 4, 4])
  })

  it('opens with OpenCV’s anchor, which shifts even kernels by a pixel', () => {
    const row = { w: 30, h: 1, data: new Uint8Array(30) }
    row.data.fill(255, 10, 20)
    const on = (g: { data: Uint8Array }) => g.data.reduce<number[]>((a, v, i) => (v ? [...a, i] : a), [])
    expect(on(open(row, 5, 1))).toEqual([10, 11, 12, 13, 14, 15, 16, 17, 18, 19])
    expect(on(open(row, 4, 1))).toEqual([11, 12, 13, 14, 15, 16, 17, 18, 19, 20])
  })

  it('traces a component the way findContours does and simplifies it like approxPolyDP', () => {
    const w = 20, h = 20, labels = new Int32Array(w * h)
    for (let y = 3; y < 8; y++) for (let x = 4; x < 12; x++) labels[y * w + x] = 1
    for (let y = 8; y < 12; y++) for (let x = 4; x < 7; x++) labels[y * w + x] = 1
    const c = traceOuter(labels, w, h, 1, 4, 3)
    expect(c).toEqual([4, 3, 4, 11, 6, 11, 6, 8, 7, 7, 11, 7, 11, 3])
    expect(approxPolyDP(c, 1.5, true)).toEqual([11, 3, 4, 3, 4, 11, 6, 11, 7, 7, 11, 7]) // as cv2.approxPolyDP gives it
    expect(approxPolyDP([0, 0, 0, 50, 1, 51, 50, 51, 50, 0], 2, true)).toEqual([0, 0, 0, 50, 50, 51, 50, 0])
  })
})
