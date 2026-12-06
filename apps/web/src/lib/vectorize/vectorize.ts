// Turn a floor-plan image into walls, rooms and openings, in the browser.
//
// A step-for-step port of the backend's crib/pipeline/vectorize.py, so a plan reads the same with or
// without the server. Residential plans are overwhelmingly axis-aligned line drawings: walls are the
// long, thick strokes, everything else (dimension lines, hatching, text, furniture) is thin or
// short. That is enough structure to vectorise them without a trained model:
//
//   binarise → keep thick strokes → split into horizontal and vertical runs → merge collinear runs,
//   recording the gaps between them as doors and windows → flood-fill what the walls enclose to get
//   rooms.
//
// Everything is returned in plan metres, using the same placement as the reference drawing in the 2D
// editor, so the generated building lands exactly on the image it came from.

import type { Opening, Room, Vec2, Wall } from '../types'
import {
  type Affine, type Gray, adaptiveThresholdInv, approxPolyDP, blank, close, components, deskewAngle, dilate,
  drawLine, gaussianBlur5, invertAffine, not, open, or, resizeArea, rotationMatrix, roundHalfEven, traceOuter,
  warpAffine,
} from './image'

export const MAX_SIDE = 2400 // plans beyond this are downscaled before processing

export interface Tuning {
  /** anything thinner (m) is a dimension line, not a wall */
  minWall: number
  maxWall: number
  /** shortest stroke (m) we will call a wall */
  minRun: number
  doorRange: [number, number]
  windowRange: [number, number]
  /** how far (m) a gap in the detected network may be bridged before flood fill */
  bridge: number
  /** room area bounds, m² */
  minRoom: number
  maxRoom: number
}

export const TUNING: Tuning = {
  minWall: 0.06, maxWall: 0.6, minRun: 0.55, doorRange: [0.55, 1.6], windowRange: [0.5, 3.0],
  bridge: 0.2, minRoom: 1.2, maxRoom: 120,
}

export type VectorizeOptions = { metresPerPx: number; origin?: [number, number] } & Partial<Tuning>

/** Same shape as the backend's POST /vectorize answer (as_level_patch). */
export interface VectorizeResult {
  walls: Wall[]
  rooms: Room[]
  openings: Opening[]
  notes: string[]
}

type Gap = [number, number]
/** a straight run of ink along one axis, in pixels */
interface Line { start: number; end: number; centre: number; thick: number; gaps: Gap[] }
interface PxWall {
  x0: number; y0: number; x1: number; y1: number; thick: number; axis: 0 | 1
  /** backend number kinds (see pyRound): the centreline coordinate always comes from OpenCV's stats;
   *  start and end only once snapped onto another wall; the thickness when it is a gap between faces */
  npStart: boolean; npEnd: boolean; npThick: boolean
}

function uid(prefix: string): string {
  const b = crypto.getRandomValues(new Uint8Array(4))
  return `${prefix}_${Array.from(b, (v) => v.toString(16).padStart(2, '0')).join('')}`
}

/** round(v, digits) as the backend computes it. Python rounds a float on its exact binary value (as
 *  toFixed does), ties to even; numpy, which holds anything that came out of OpenCV's stats or went
 *  through the deskew matrix, rounds v × 10^digits to even instead. They disagree on values such as
 *  2.865, common at 1 cm per pixel, so each number below remembers which kind the backend holds. */
function pyRound(v: number, digits: number, numpy: boolean): number {
  const tie = v * 2 ** (digits + 1) // an odd integer here means v is exactly halfway
  if (numpy || (Number.isInteger(tie) && tie % 2 !== 0)) return roundHalfEven(v * 10 ** digits) / 10 ** digits
  return Number(v.toFixed(digits))
}

/** Grayscale from canvas RGBA, with any transparency flattened onto white paper.
 *
 *  A PNG exported from a drawing tool often has a transparent background; read as plain grayscale
 *  its strokes come out black on black and nothing is detected. Arithmetic as the backend's (float32
 *  blend, truncated, then OpenCV's fixed-point BGR→gray). */
export function toGray(rgba: Uint8ClampedArray, w: number, h: number): Uint8Array {
  const out = new Uint8Array(w * h), f = Math.fround
  for (let i = 0, j = 0; i < out.length; i++, j += 4) {
    let r = rgba[j], g = rgba[j + 1], b = rgba[j + 2]
    const a = rgba[j + 3]
    if (a !== 255) {
      const t = f(a / 255), paper = f(255 * f(1 - t))
      r = Math.trunc(f(f(r * t) + paper)); g = Math.trunc(f(f(g * t) + paper)); b = Math.trunc(f(f(b * t) + paper))
    }
    out[i] = (r * 4899 + g * 9617 + b * 1868 + 8192) >> 14
  }
  return out
}

/** Walls white on black, robust to a photographed drawing with uneven lighting. */
function binarise(gray: Gray): Gray {
  const blur = gaussianBlur5(gray)
  // a photo of a plan has a slow brightness gradient; a scan does not. Adaptive handles both.
  const bw = adaptiveThresholdInv(blur, 51, 15)
  // drop salt noise from paper grain
  return open(bw, 3, 3)
}

/** Straight runs in `mask` as [start, end, centre, thickness] in pixels along `axis`. */
function strokes(mask: Gray, axis: 0 | 1, o: Tuning, px: number): [number, number, number, number][] {
  const out: [number, number, number, number][] = []
  const { n, stats } = components(mask, 8)
  const minRun = 0.3 / px // short pieces are stitched back together below
  for (let i = 1; i < n; i++) {
    const x = stats[i * 5], y = stats[i * 5 + 1], w = stats[i * 5 + 2], h = stats[i * 5 + 3], area = stats[i * 5 + 4]
    const [length, thick] = axis === 0 ? [w, h] : [h, w]
    if (length < minRun || thick > o.maxWall / px) continue
    if (area < 0.3 * w * h) continue
    out.push(axis === 0 ? [x, x + w, y + h / 2, h] : [y, y + h, x + w / 2, w])
  }
  return out
}

/** Rebuild each face of a wall into one long line, remembering where it was interrupted.
 *
 *  Junctions and doorways both chop a drawn wall line into pieces. Stitching them back while keeping
 *  the gaps is what later tells a doorway (a gap on both faces) from a T-junction (a gap on one face
 *  only). */
function stitch(lines: [number, number, number, number][], o: Tuning, px: number): Line[] {
  const tol = Math.max(2.5, 0.06 / px)
  const maxGap = o.windowRange[1] / px
  const buckets = new Map<number, [number, number, number, number][]>()
  for (const ln of lines) {
    const key = roundHalfEven(ln[2] / tol)
    const b = buckets.get(key)
    if (b) b.push(ln)
    else buckets.set(key, [ln])
  }
  const out: Line[] = []
  for (const group of buckets.values()) {
    group.sort((a, b) => a[0] - b[0])
    let cur: Line = { start: group[0][0], end: group[0][1], centre: group[0][2], thick: group[0][3], gaps: [] }
    for (const [s0, e0, c0, t0] of group.slice(1)) {
      const gap = s0 - cur.end
      if (gap <= maxGap) {
        if (gap > 0.12 / px) cur.gaps.push([cur.end, s0])
        cur.end = Math.max(cur.end, e0)
        cur.thick = Math.max(cur.thick, t0)
      } else {
        out.push(cur)
        cur = { start: s0, end: e0, centre: c0, thick: t0, gaps: [] }
      }
    }
    out.push(cur)
  }
  return out.filter((ln) => ln.end - ln.start >= o.minRun / px)
}

const asWall = (start: number, end: number, centre: number, thick: number, axis: 0 | 1, npThick: boolean): PxWall => ({
  ...(axis === 0 ? { x0: start, y0: centre, x1: end, y1: centre } : { x0: centre, y0: start, x1: centre, y1: end }),
  thick, axis, npStart: false, npEnd: false, npThick,
})

/** Pair the two faces of each wall; a gap in both faces at the same place is a doorway. */
function wallsFromLines(lines: [number, number, number, number][], axis: 0 | 1, o: Tuning, px: number): [PxWall[], Gap[][]] {
  const minT = o.minWall / px, maxT = o.maxWall / px
  const walls: PxWall[] = [], gapsPerWall: Gap[][] = []
  const stitched = stitch(lines, o, px)
  // a solid (filled) wall is one thick stroke; an outlined one is two thin faces to pair up
  for (const ln of stitched) {
    if (ln.thick < minT) continue
    walls.push(asWall(ln.start, ln.end, ln.centre, ln.thick, axis, false))
    gapsPerWall.push(ln.gaps)
  }
  const thin = stitched.filter((ln) => ln.thick < minT).sort((a, b) => a.centre - b.centre)
  const used = thin.map(() => false)
  for (let i = 0; i < thin.length; i++) {
    if (used[i]) continue
    const a = thin[i]
    let best: { j: number; gap: number; s0: number; s1: number } | null = null
    for (let j = i + 1; j < thin.length; j++) {
      const b = thin[j], gap = b.centre - a.centre
      if (gap < minT) continue
      if (gap > maxT) break
      if (used[j]) continue
      const overlap = Math.min(a.end, b.end) - Math.max(a.start, b.start)
      if (overlap < o.minRun / px) continue
      if (!best || gap < best.gap) best = { j, gap, s0: Math.max(a.start, b.start), s1: Math.min(a.end, b.end) }
    }
    if (!best) continue
    const { j, gap, s0, s1 } = best, b = thin[j]
    used[i] = used[j] = true
    walls.push(asWall(s0, s1, (a.centre + b.centre) / 2, gap, axis, true))
    const shared: Gap[] = []
    for (const ga of a.gaps) {
      for (const gb of b.gaps) {
        const lo = Math.max(ga[0], gb[0], s0), hi = Math.min(ga[1], gb[1], s1)
        if (hi - lo >= o.doorRange[0] / px) shared.push([lo, hi])
      }
    }
    gapsPerWall.push(shared)
  }
  return [walls, gapsPerWall]
}

/** Extend wall ends onto the wall they nearly meet, so corners close and rooms are watertight. */
function snapCorners(walls: PxWall[], px: number, reachM = 0.45): void {
  const reach = reachM / px
  for (const w of walls) {
    for (const other of walls) {
      if (other.axis === w.axis) continue
      if (w.axis === 0) {
        const ox = other.x0
        if (Math.min(other.y0, other.y1) - reach <= w.y0 && w.y0 <= Math.max(other.y0, other.y1) + reach) {
          if (Math.abs(w.x0 - ox) <= reach) { w.x0 = ox; w.npStart = true }
          if (Math.abs(w.x1 - ox) <= reach) { w.x1 = ox; w.npEnd = true }
        }
      } else {
        const oy = other.y0
        if (Math.min(other.x0, other.x1) - reach <= w.x0 && w.x0 <= Math.max(other.x0, other.x1) + reach) {
          if (Math.abs(w.y0 - oy) <= reach) { w.y0 = oy; w.npStart = true }
          if (Math.abs(w.y1 - oy) <= reach) { w.y1 = oy; w.npEnd = true }
        }
      }
    }
  }
}

/** Enclosed free space = rooms. The outside is the component that touches the border.
 *
 *  Detection never returns a perfectly closed network — a doorway is a deliberate gap, and a drawn
 *  wall loses a few pixels at every junction. Bridging along each wall direction (rather than with a
 *  square kernel, which would eat into the rooms) closes both without merging rooms through wide
 *  openings. */
function roomsFrom(mask: Gray, o: Tuning, px: number): Vec2[][] {
  const bridge = Math.max(3, roundHalfEven(o.bridge / px))
  const solid = dilate(or(close(mask, bridge, 1), close(mask, 1, bridge)), 3, 3)
  const { w, h } = solid
  const { n, stats, labels: lab } = components(not(solid), 4, true)
  const border = new Set<number>()
  for (let x = 0; x < w; x++) { border.add(lab[x]); border.add(lab[(h - 1) * w + x]) }
  for (let y = 0; y < h; y++) { border.add(lab[y * w]); border.add(lab[y * w + w - 1]) }
  const polys: Vec2[][] = []
  for (let i = 1; i < n; i++) {
    if (border.has(i)) continue
    const areaM2 = stats[i * 5 + 4] * px * px
    if (!(o.minRoom <= areaM2 && areaM2 <= o.maxRoom)) continue
    // the contour starts at the component's first pixel in raster order: top row of its box
    const y0 = stats[i * 5 + 1]
    let x0 = stats[i * 5]
    while (lab[y0 * w + x0] !== i) x0++
    const approx = approxPolyDP(traceOuter(lab, w, h, i, x0, y0), 0.12 / px, true)
    const k = approx.length / 2
    if (k < 3 || k > 16) continue
    polys.push(Array.from({ length: k }, (_, j): Vec2 => [approx[2 * j], approx[2 * j + 1]]))
  }
  return polys
}

/** Pull room outlines onto the wall centrelines.
 *
 *  Flood fill returns the free space *between* the wall faces, so every room comes out half a wall
 *  thin on each side — about 20 m² short on a house this size. Plans are dimensioned to centrelines,
 *  so that is where the outlines belong. */
function snapRooms(polys: Vec2[][], walls: PxWall[], px: number, tolM = 0.4): void {
  const tol = tolM / px
  const vx = [...new Set(walls.filter((w) => w.axis === 1).map((w) => w.x0))].sort((a, b) => a - b)
  const hy = [...new Set(walls.filter((w) => w.axis === 0).map((w) => w.y0))].sort((a, b) => a - b)
  if (!vx.length && !hy.length) return
  const nearest = (value: number, candidates: number[]) => {
    if (!candidates.length) return value
    let best = candidates[0]
    for (const c of candidates) if (Math.abs(c - value) < Math.abs(best - value)) best = c
    return Math.abs(best - value) <= tol ? best : value
  }
  for (const poly of polys) {
    for (const pt of poly) {
      pt[0] = nearest(pt[0], vx)
      pt[1] = nearest(pt[1], hy)
    }
  }
}

/** Read a plan. `gray` is width × height 8-bit luminance (see toGray); metresPerPx and origin place
 *  it in plan metres, as the drawing's calibration in the editor does. */
export function vectorize(gray: Uint8Array, width: number, height: number, opt: VectorizeOptions): VectorizeResult {
  if (!(opt.metresPerPx > 0)) throw new Error('calibrate the drawing first')
  if (gray.length !== width * height || width < 1 || height < 1) throw new Error('cannot read the image')
  const o: Tuning = { ...TUNING }
  for (const k of Object.keys(TUNING) as (keyof Tuning)[]) {
    if (opt[k] !== undefined) (o as unknown as Record<string, unknown>)[k] = opt[k]
  }

  let img: Gray = { w: width, h: height, data: gray }
  const scale = Math.min(1, MAX_SIDE / Math.max(width, height))
  if (scale < 1) img = resizeArea(img, scale)
  const px = opt.metresPerPx / scale // metres per pixel *of the processed image*

  let bw = binarise(img)

  // square the drawing up first; everything downstream assumes axis-aligned walls
  const angle = deskewAngle(bw)
  let inverse: Affine | null = null
  if (Math.abs(angle) > 0.05) {
    const rot = rotationMatrix(img.w / 2, img.h / 2, angle)
    img = warpAffine(img, rot)
    bw = binarise(img)
    inverse = invertAffine(rot)
  }

  // long straight strokes only: text, hatching and furniture outlines disappear here
  const runPx = Math.max(6, roundHalfEven(o.minRun / px))
  const horiz = open(bw, runPx, 1)
  const vert = open(bw, 1, runPx)

  const [hw, hg] = wallsFromLines(strokes(horiz, 0, o, px), 0, o, px)
  const [vw, vg] = wallsFromLines(strokes(vert, 1, o, px), 1, o, px)
  let walls = [...hw, ...vw]
  const minOpening = o.doorRange[0] / px
  // gap centres in absolute pixels along the wall's axis: snapping below moves wall starts, and the
  // offset the app reads is measured from the start, so it is only computed afterwards
  const gapCentres: [number, number, number][] = []
  ;[...hg, ...vg].forEach((gaps, index) => {
    for (const [lo, hi] of gaps) {
      // a sliver in a solid wall is a junction artefact, not a door
      if (hi - lo >= minOpening) gapCentres.push([index, (lo + hi) / 2, hi - lo])
    }
  })
  snapCorners(walls, px)

  // rooms come from the cleaned wall mask, so furniture and text cannot close a region
  const wallMask = blank(img.w, img.h)
  for (const w of walls) {
    drawLine(wallMask, Math.trunc(w.x0), Math.trunc(w.y0), Math.trunc(w.x1), Math.trunc(w.y1), 255, Math.max(2, roundHalfEven(w.thick)))
  }

  // snapping can pull both ends of a short stub onto the same wall: such a stub still helps close a
  // room in the mask above, but as a wall of the plan it is a zero-length artefact
  const remap = new Map<number, number>()
  walls = walls.filter((w, i) => {
    const keep = Math.hypot(w.x1 - w.x0, w.y1 - w.y0) >= o.minWall / px
    if (keep) remap.set(i, remap.size)
    return keep
  })
  const openings: [number, number, number][] = []
  for (const [index, centre, width] of gapCentres) {
    const k = remap.get(index)
    if (k === undefined) continue
    const w = walls[k]
    const [base, end] = w.axis === 0 ? [w.x0, w.x1] : [w.y0, w.y1]
    const offset = centre - base
    if (0 < offset && offset < end - base) openings.push([k, offset, width])
  }

  const polys = roomsFrom(wallMask, o, px)
  snapRooms(polys, walls, px)

  const [ox, oy] = opt.origin ?? [0, 0]
  const toM = (x: number, y: number, npX = false, npY = false): Vec2 => {
    if (inverse) { // undo the deskew so the result lands on the drawing as imported
      [x, y] = [inverse[0] * x + inverse[1] * y + inverse[2], inverse[3] * x + inverse[4] * y + inverse[5]]
      npX = npY = true
    }
    return [pyRound(ox + x * px, 3, npX), pyRound(oy + y * px, 3, npY)]
  }

  const res: VectorizeResult = { walls: [], rooms: [], openings: [], notes: [] }
  if (!walls.length) {
    res.notes.push('no walls found — check the scale, or the drawing may be too faint')
    return res
  }
  // the outer ring of walls is the envelope: thicker, and marked load-bearing
  const xs = walls.flatMap((w) => [w.x0, w.x1]), ys = walls.flatMap((w) => [w.y0, w.y1])
  const [bx0, by0, bx1, by1] = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]
  const edge = 0.8 / px
  for (const w of walls) {
    const nearEdge = Math.min(w.x0, w.x1) <= bx0 + edge || Math.max(w.x0, w.x1) >= bx1 - edge
      || Math.min(w.y0, w.y1) <= by0 + edge || Math.max(w.y0, w.y1) >= by1 - edge
    const thickness = Math.max(0.07, Math.min(o.maxWall, pyRound(w.thick * px, 2, w.npThick)))
    const h = w.axis === 0
    res.walls.push({
      id: uid('w'), from: toM(w.x0, w.y0, !h || w.npStart, h || w.npStart), to: toM(w.x1, w.y1, !h || w.npEnd, h || w.npEnd),
      thickness, exterior: nearEdge && thickness >= 0.15,
    })
  }

  for (const [index, centrePx, widthPx] of openings) {
    const width = pyRound(widthPx * px, 2, false), wall = res.walls[index]
    const type = wall.exterior && width >= o.windowRange[0] ? 'window' : 'door'
    res.openings.push({
      id: uid('o'), wall: wall.id, type, offset: pyRound(centrePx * px, 2, walls[index].npStart), width: Math.min(width, 3.0),
      height: type === 'window' ? 1.25 : 2.04, sill: type === 'window' ? 0.95 : 0.0,
    })
  }

  polys.forEach((poly, i) => {
    res.rooms.push({
      id: uid('r'), name: `Room ${i + 1}`, type: 'living', polygon: poly.map(([x, y]) => toM(x, y)),
      floor: 'parquet', wallColor: '#efeae2', ceiling: true,
    })
  })

  res.notes.push(`${res.walls.length} walls, ${res.rooms.length} rooms, ${res.openings.length} openings`
    + (Math.abs(angle) > 0.05 ? `, deskewed ${angle >= 0 ? '+' : ''}${angle.toFixed(2)}°` : ''))
  return res
}
