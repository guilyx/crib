// Room types for a traced plan. The vectoriser only finds polygons, so every room arrives typed
// 'living'. What the geometry does say — size, shape, doors, windows, which rooms touch, where the
// stairs are — is enough for a good first guess. Types are assigned for the whole level at once
// (one living room, one kitchen next to it, at least one bathroom) rather than room by room.
// Only geometry and openings are read, never the current type or name, so re-running is stable.
import { pointInPoly, polyArea } from './geometry'
import type { Level, Opening, Room, RoomType, Vec2, Wall } from './types'

export interface RoomGuess { type: RoomType; name: string; confidence: number }

export const ROOM_NAMES: Record<RoomType, string> = {
  living: 'Living room', kitchen: 'Kitchen', bedroom: 'Bedroom', bathroom: 'Bathroom', wc: 'WC',
  corridor: 'Hall', storage: 'Storage', garage: 'Garage', stairs: 'Stairs', laundry: 'Laundry', outdoor: 'Terrace',
}

const DOORS = new Set<string>(['door', 'french', 'garage'])
const GLAZED = new Set<string>(['window', 'french', 'glassblock'])

interface Info {
  i: number; room: Room; area: number; perim: number; width: number; aspect: number
  spans: Map<string, [number, number][]> // wall id → stretches of that wall along this room
  cover: number[] // per edge: length with a wall along it
  exposed: number // perimeter length with neither a wall nor another room along it
  doors: Opening[]; windows: number; french: boolean; garage: boolean; extDoor: boolean
  nbrs: Set<number> // rooms sharing a boundary
  opensTo: Set<number> // rooms reached through a door or hatch
  stairs: number; stairStart: boolean // m² of stair/stairwell inside, and whether a flight starts here
}

/** Stretch of wall `w` (as offsets along it) that runs along the room edge a→b, if any: parallel
 *  and within ~0.3 m, since room polygons follow wall faces and walls are stored by centreline. */
function along(w: Wall, a: Vec2, b: Vec2): [number, number] | null {
  const wx = w.to[0] - w.from[0], wy = w.to[1] - w.from[1], L = Math.hypot(wx, wy)
  const ex = b[0] - a[0], ey = b[1] - a[1], el = Math.hypot(ex, ey)
  if (L < 1e-6 || el < 1e-6) return null
  const ux = wx / L, uy = wy / L
  if (Math.abs(ux * ey - uy * ex) > 0.1 * el) return null
  const mx = (a[0] + b[0]) / 2 - w.from[0], my = (a[1] + b[1]) / 2 - w.from[1]
  if (Math.abs(ux * my - uy * mx) > Math.max(0.3, w.thickness / 2 + 0.15)) return null
  const t0 = (a[0] - w.from[0]) * ux + (a[1] - w.from[1]) * uy, t1 = t0 + ex * ux + ey * uy
  const lo = Math.max(0, Math.min(t0, t1)), hi = Math.min(L, Math.max(t0, t1))
  return hi - lo > 0.1 ? [lo, hi] : null
}

/** How much of edge a→b another room's boundary runs along: parallel edges at most a partition
 *  apart. Works for open-plan boundaries that have no wall at all. */
function shared(a: Vec2, b: Vec2, q: Vec2[]) {
  const ex = b[0] - a[0], ey = b[1] - a[1], el = Math.hypot(ex, ey)
  let len = 0
  if (el < 0.1) return 0
  for (let j = 0; j < q.length; j++) {
    const c = q[j], d = q[(j + 1) % q.length], fx = d[0] - c[0], fy = d[1] - c[1], fl = Math.hypot(fx, fy)
    if (fl < 0.1 || Math.abs(ex * fy - ey * fx) > 0.1 * el * fl) continue
    if (Math.abs(ex * (c[1] - a[1]) - ey * (c[0] - a[0])) / el > 0.4) continue
    const t0 = ((c[0] - a[0]) * ex + (c[1] - a[1]) * ey) / el, t1 = ((d[0] - a[0]) * ex + (d[1] - a[1]) * ey) / el
    len += Math.max(0, Math.min(el, Math.max(t0, t1)) - Math.max(0, Math.min(t0, t1)))
  }
  return len
}

const best = <T>(xs: T[], f: (x: T) => number) => xs.reduce<T | undefined>((b, x) => (b === undefined || f(x) > f(b) ? x : b), undefined)

/** Type, English name and confidence (0–1) for every room of a level, keyed by room id. Walls not
 *  flagged exterior count as exterior where no room lies on their other side, unless the caller
 *  passes `exteriorWallIds`. */
export function guessRoomTypes(level: Level, opts: { exteriorWallIds?: Set<string> } = {}): Record<string, RoomGuess> {
  const info: Info[] = level.rooms.filter((r) => r.polygon.length >= 3).map((room, i) => {
    const poly = room.polygon, spans = new Map<string, [number, number][]>()
    let perim = 0
    const cover = poly.map((a, k) => {
      const b = poly[(k + 1) % poly.length]
      let c = 0
      for (const w of level.walls) {
        const s = along(w, a, b)
        if (!s) continue
        spans.set(w.id, [...(spans.get(w.id) ?? []), s])
        c += s[1] - s[0]
      }
      perim += Math.hypot(b[0] - a[0], b[1] - a[1])
      return c
    })
    // the rectangle with this area and perimeter: its short side is how wide the room feels
    const area = polyArea(poly), h = perim / 2
    const width = (h - Math.sqrt(Math.max(0, h * h - 4 * area))) / 2
    return {
      i, room, area, perim, width, aspect: width > 1e-6 ? area / width / width : 1, spans, cover, exposed: 0,
      doors: [], windows: 0, french: false, garage: false, extDoor: false, nbrs: new Set(), opensTo: new Set(), stairs: 0, stairStart: false,
    }
  })
  const n = info.length, walls = new Map(level.walls.map((w) => [w.id, w]))
  for (const o of level.openings) {
    const w = walls.get(o.wall)
    if (!w) continue
    const owners = info.filter((r) => r.spans.get(o.wall)?.some(([lo, hi]) => o.offset >= lo - 0.05 && o.offset <= hi + 0.05))
    // exterior: as the caller says, else as flagged, else when no room lies on its other side
    const ext = !!o.exterior || (opts.exteriorWallIds ? opts.exteriorWallIds.has(w.id) : w.exterior || owners.length === 1)
    for (const r of owners) {
      if (DOORS.has(o.type)) r.doors.push(o)
      if (GLAZED.has(o.type) && ext) r.windows++
      r.french ||= o.type === 'french'
      r.garage ||= o.type === 'garage'
      r.extDoor ||= DOORS.has(o.type) && owners.length === 1 && ext
    }
    if (owners.length === 2 && (DOORS.has(o.type) || o.type === 'hatch')) {
      owners[0].opensTo.add(owners[1].i)
      owners[1].opensTo.add(owners[0].i)
    }
  }
  for (const r of info) {
    const poly = r.room.polygon
    poly.forEach((a, k) => {
      const b = poly[(k + 1) % poly.length]
      let c = 0
      for (const q of info) {
        const len = q === r ? 0 : shared(a, b, q.room.polygon)
        if (len >= 0.3) r.nbrs.add(q.i)
        c += len
      }
      r.exposed += Math.max(0, Math.hypot(b[0] - a[0], b[1] - a[1]) - Math.max(c, r.cover[k]))
    })
  }

  // Stairs: sample each flight and each stairwell hole, credit the rooms the samples fall in. A
  // flight's first step or a hole marks the stair room itself; a flight merely passing over a
  // room (a cellar under the stairs) needs to cover most of it.
  const credit = (p: Vec2, cell: number, mark: boolean) => {
    for (const r of info) if (pointInPoly(p, r.room.polygon)) { r.stairs += cell; r.stairStart ||= mark }
  }
  for (const s of level.stairs ?? []) {
    const len = s.steps * s.run, nu = Math.max(2, Math.ceil(len / 0.2)), nv = Math.max(2, Math.ceil(s.width / 0.2))
    for (let u = 0; u < nu; u++) for (let v = 0; v < nv; v++) {
      const a = (len * (u + 0.5)) / nu, b = s.width * ((v + 0.5) / nv - 0.5)
      credit([s.from[0] + s.dir[0] * a - s.dir[1] * b, s.from[1] + s.dir[1] * a + s.dir[0] * b], (len * s.width) / nu / nv, u === 0)
    }
  }
  for (const hole of level.floorHoles ?? []) {
    const xs = hole.map((p) => p[0]), ys = hole.map((p) => p[1])
    for (let x = Math.min(...xs) + 0.1; x < Math.max(...xs); x += 0.2) for (let y = Math.min(...ys) + 0.1; y < Math.max(...ys); y += 0.2) {
      if (pointInPoly([x, y], hole)) credit([x, y], 0.04, true)
    }
  }

  const out: ({ type: RoomType; confidence: number } | undefined)[] = Array.from({ length: n })
  const doorInfo = level.openings.some((o) => DOORS.has(o.type))
  const windowInfo = level.openings.some((o) => GLAZED.has(o.type))
  const k = doorInfo ? 1 : 0.8 // without openings every guess rests on area alone
  const set = (r: Info, type: RoomType, confidence: number) => { out[r.i] = { type, confidence: Math.round(confidence * 100) / 100 } }
  const open = () => info.filter((r) => !out[r.i])

  // 1. What the plan states outright.
  for (const r of info) {
    if ((r.stairStart && r.stairs >= 0.3 * r.area) || r.stairs >= 0.6 * r.area) set(r, 'stairs', 0.9)
    else if (level.walls.length && r.exposed > 0.5 * r.perim) set(r, 'outdoor', 0.6) // mostly open to nothing: balcony, terrace
    else if (r.area >= 15 && r.garage) set(r, 'garage', 0.9)
  }
  // 2. Circulation: long and thin touching many rooms, or a small windowless room most doors open off.
  for (const r of open()) {
    const thin = r.width <= 1.6 && r.aspect >= 2
    // without doors to go by, "many" has to mean more: a long bathroom also touches three rooms
    const many = doorInfo ? r.nbrs.size >= 3 && r.doors.length >= 2 : r.nbrs.size >= 4 || (r.nbrs.size >= 3 && r.aspect >= 3)
    if (thin && r.area >= 2.5 && many) set(r, 'corridor', 0.75 * k)
    else if (r.area <= 10 && r.doors.length >= 3 && r.windows === 0) set(r, 'corridor', 0.6)
    // no door of its own on a plan that has doors: open to its neighbours (a landing), or shut off (a shed)
    else if (doorInfo && !r.doors.length && !r.windows && r.area < 8 && r.nbrs.size >= 2) set(r, 'corridor', 0.4)
    else if (doorInfo && !r.doors.length && !r.windows && r.nbrs.size <= 1) set(r, 'storage', 0.4)
  }
  // 3. Living: the biggest, brightest room left — if it stands out. A floor of bedrooms has a
  //    biggest room too, but it is not much bigger than the next one and has no extra windows.
  const rest = open()
  const liv = best(rest, (r) => r.area + 2 * r.windows + (r.french ? 3 : 0))
  const next = Math.max(0, ...rest.filter((r) => r !== liv).map((r) => r.area))
  if (liv && (rest.length === 1 || (liv.area >= 10 && (liv.windows >= 2 || liv.french || liv.area >= 20 || liv.area >= 1.25 * next)))) {
    const top = rest.every((r) => r.area <= liv.area && r.windows <= liv.windows)
    set(liv, 'living', (n === 1 ? 0.5 : top ? 0.8 : 0.6) * k)
  }
  // 4. Kitchen: one room beside the living room, with a window, of kitchen size; one that opens
  //    straight onto the living room (door or hatch) beats one that merely shares a wall.
  if (liv && out[liv.i]) {
    const pool = open().filter((r) => r.area >= 5 && r.area <= 16 && r.nbrs.has(liv.i) && (r.windows > 0 || !windowInfo))
    const kit = best(pool, (r) => (r.opensTo.has(liv.i) ? 3 : 0) + (r.doors.length >= 2 ? 1 : 0) + (r.extDoor ? 1 : 0) - 0.2 * Math.abs(r.area - 10))
    if (kit) set(kit, 'kitchen', (kit.opensTo.has(liv.i) ? 0.7 : 0.5) * k)
  }
  // 5. Everything else by size. A home with no bedroom-sized room left sleeps in its second big room.
  const bedroomSized = open().some((r) => r.area > 8 && r.area <= 25)
  for (const r of open()) {
    const d = r.doors.length
    if (r.area <= 2.5) set(r, r.area < 0.9 || r.doors.some((o) => o.width < 0.6) ? 'storage' : 'wc', 0.6 * k) // a narrow door is a cupboard
    else if (r.area <= 8) set(r, doorInfo && d >= 2 && !r.windows ? 'corridor' : 'bathroom', 0.55 * k)
    else if (r.area <= 25) set(r, 'bedroom', (r.windows && d <= 1 ? 0.7 : 0.5) * k)
    else set(r, bedroomSized ? 'living' : 'bedroom', 0.5 * k) // a second very large room: a second living space, or the bedroom
  }
  // 6. A home of three rooms or more has a bathroom somewhere: take the likeliest small room.
  if (n >= 3 && !out.some((g) => g?.type === 'bathroom')) {
    const beds = out.filter((g) => g?.type === 'bedroom').length
    const pool = info.filter((r) => {
      const t = out[r.i]?.type
      return (t === 'bedroom' && beds >= 2 && r.area <= 10) || ((t === 'wc' || t === 'storage') && r.area >= 1.6)
    })
    const b = best(pool, (r) => -Math.abs(r.area - 4))
    if (b) set(b, 'bathroom', 0.4 * k)
  }

  // Names: duplicates numbered biggest first ("Bedroom 1" is the main bedroom).
  const count = new Map<RoomType, Info[]>()
  for (const r of info) { const t = out[r.i]?.type; if (t) count.set(t, [...(count.get(t) ?? []), r]) }
  const result: Record<string, RoomGuess> = {}
  for (const r of info) {
    const g = out[r.i]
    if (!g) continue
    const same = count.get(g.type) ?? []
    const rank = [...same].sort((a, b) => b.area - a.area || a.i - b.i).indexOf(r) + 1
    result[r.room.id] = { type: g.type, name: same.length > 1 ? `${ROOM_NAMES[g.type]} ${rank}` : ROOM_NAMES[g.type], confidence: g.confidence }
  }
  return result
}

// Order matters where labels combine: "Salle d'eau / WC" is a bathroom, "Séjour-cuisine" a living room.
const LABELS: [RoomType, RegExp][] = [
  ['stairs', /\b(escaliers?|tremie|stairs?|staircase|stairwell)\b/],
  ['garage', /\b(garage|carport)\b/],
  ['bathroom', /\b(sdb|sde|salle de bains?|salle d eau|bains?|baths?|bathroom|douche|shower|en ?suite|washroom)\b/],
  ['wc', /\b(wc|w c|toilettes?|toilets?|loo|powder room)\b/],
  ['laundry', /\b(buanderie|lingerie|laundry|utility)\b/],
  ['living', /\b(sejour|salon|salle a manger|sam|piece de vie|repas|living|lounge|family room|dining|great room|den)\b/],
  ['kitchen', /\b(cuisine|cuisinette|kitchen|kitchenette)\b/],
  ['bedroom', /\b(chambre|ch|suite parentale|bureau|bed|bedroom|master|nursery|office|study)\b/],
  ['corridor', /\b(degagement|couloir|entree|hall|palier|vestibule|circulation|sas|hallway|corridor|landing|foyer|entry|passage)\b/],
  ['storage', /\b(cellier|placard|rangement|dressing|debarras|cave|grenier|remise|reserve|closet|storage|cellar|pantry|attic|shed)\b/],
  ['outdoor', /\b(terrasse|balcon|jardin|loggia|cour|balcony|terrace|patio|deck|garden|porch|yard)\b/],
]

/** Room type from free text read off a plan (OCR, a vision model, a user's label), in English or
 *  French. Offices map to 'bedroom' (furnished with a desk); unknown text gives null. */
export function typeFromLabel(text: string): RoomType | null {
  const s = text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/(\d+)/g, ' $1 ').replace(/[^a-z0-9]+/g, ' ')
  return LABELS.find(([, re]) => re.test(s))?.[0] ?? null
}
