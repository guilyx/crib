// What an agent can do in crib: every edit the app's panels and assistant make, by the same code
// (layout, styles, structure, stairs, cad), as MCP tools. Plan metres: x grows east, y grows south.
// Edits read the project from `now` and write to the drafts: effectiveLevel and the other memoised
// helpers must only ever see `now`.
import { CATALOG, CATALOG_LIST } from '../lib/catalog'
import { toDXF, toIFC, toSVG } from '../lib/cad'
import { pointInPoly, polyArea, polyBounds } from '../lib/geometry'
import { t } from '../lib/i18n'
import { inventory, inventoryCSV } from '../lib/inventory'
import { furnishIn, placeIn } from '../lib/layout'
import { measure } from '../lib/models'
import { priceOf } from '../lib/prices'
import { isRoomPlan, parseRoomPlan } from '../lib/roomplan'
import { guessRoomTypes, typeFromLabel } from '../lib/roomtype'
import { sheetHTML } from '../lib/sheet'
import { snapToWall } from '../lib/snap'
import { drawStair, stairwell } from '../lib/stairs'
import { effectiveLevel, OPENING_SIZES } from '../lib/structure'
import { FLOOR_LABELS, nameRooms, ROOM_STYLES, styleFor } from '../lib/styles'
import type { Design, DesignItem, FloorMaterialId, HousePlan, Level, OpeningType, Room, RoomType, Vec2, Wall } from '../lib/types'
import { onOutline, openingSpot, rect, wallsFor, type Side } from './build'
import {
  bool, describe, FILE, fileOf, issues, json, LEVEL, levelOf, nameOf, norm, num, P, pick, pieceOf, plural, point, r2, r3, ROOM, roomsOf, str, tool, uid, type Tool,
} from './kit'
import { NoTab, type Docs } from './projects'

export type { Out, Tool } from './kit'

const ROOM_TYPES: RoomType[] = ['living', 'kitchen', 'bedroom', 'bathroom', 'wc', 'corridor', 'storage', 'laundry', 'stairs', 'garage', 'outdoor']
const OPENINGS: OpeningType[] = ['door', 'window', 'french', 'garage', 'glassblock', 'hatch']
const SIDES: Side[] = ['north', 'south', 'east', 'west']
const IDS = { ids: { type: 'array', description: 'The ids.', items: { type: 'string' }, minItems: 1 } }
const OUTLINE = (what: string) => ({ type: 'array', description: what, minItems: 3, items: point('A corner, [x, y].') })
const COLOR = /^#[0-9a-f]{6}$/i
const len = (w: Pick<Wall, 'from' | 'to'>) => Math.hypot(w.to[0] - w.from[0], w.to[1] - w.from[1])
const shift = (p: Vec2, dx: number, dy: number): Vec2 => [r3(p[0] + dx), r3(p[1] + dy)]
const openings = (n: number) => `${n} door${n === 1 ? '' : 's'} or window${n === 1 ? '' : 's'}`

/** Everything on one level, as get_project gives it. */
export function summary(d: Docs, id: string, level: Level) {
  const eff = effectiveLevel(d.plan, d.design, level.id), rooms = roomsOf(d, level)
  const items = d.design.items.filter((i) => i.level === level.id)
  return {
    id, name: d.plan.name, level: level.id,
    levels: d.plan.levels.map((l) => ({ id: l.id, name: l.name, elevation: r2(l.elevation), height: l.height, slab: l.slab })),
    rooms: rooms.map((r) => {
      const b = polyBounds(r.polygon), o = d.design.rooms[r.id] ?? {}
      return { id: r.id, name: r.name, type: r.type, area: r2(polyArea(r.polygon)), bounds: { x: r2(b.minX), y: r2(b.minY), width: r2(b.maxX - b.minX), depth: r2(b.maxY - b.minY) },
        outline: r.polygon.map(([x, y]) => [r2(x), r2(y)]), floor: o.floor ?? r.floor, wallColor: o.wallColor ?? r.wallColor }
    }),
    walls: eff.walls.map((w) => ({ id: w.id, from: w.from.map(r2), to: w.to.map(r2), length: r2(len(w)), thickness: w.thickness, exterior: w.exterior, ...(w.height && { height: w.height }) })),
    openings: eff.openings.map((o) => {
      const w = eff.walls.find((x) => x.id === o.wall), L = w ? len(w) || 1 : 1
      const pos = w ? [r2(w.from[0] + ((w.to[0] - w.from[0]) * o.offset) / L), r2(w.from[1] + ((w.to[1] - w.from[1]) * o.offset) / L)] : null
      return { id: o.id, type: o.type, wall: o.wall, at: pos, position: r2(o.offset / L), width: o.width, height: o.height, sill: o.sill }
    }),
    stairs: (level.stairs ?? []).map((s) => ({ id: s.id, from: s.from.map(r2), to: shift(s.from, s.dir[0] * s.run * s.steps, s.dir[1] * s.run * s.steps).map(r2), width: s.width, steps: s.steps })),
    furniture: items.map((i) => describe(i, rooms)),
    models: Object.entries(d.design.models ?? {}).map(([k, m]) => ({ piece: `model:${k}`, name: m.name, size: m.size })),
    problems: issues(d, level),
    budget: Math.round(items.reduce((s, i) => s + priceOf(i), 0)),
  }
}

/** A wall and the level it is on, wherever it is kept (the plan, or an older project's design). */
function wallIn(plan: HousePlan, design: Design, id: string): { wall: Wall; level: string } {
  for (const l of plan.levels) { const w = l.walls.find((x) => x.id === id); if (w) return { wall: w, level: l.id } }
  const w = design.addedWalls.find((x) => x.id === id)
  if (w) return { wall: w, level: w.level }
  throw new Error(`no wall ${id}: get_project lists them`)
}

/** Takes walls out, with their doors and windows. */
function dropWalls(plan: HousePlan, design: Design, ids: Set<string>) {
  for (const l of plan.levels) {
    l.walls = l.walls.filter((w) => !ids.has(w.id))
    l.openings = l.openings.filter((o) => !ids.has(o.wall))
  }
  design.addedWalls = design.addedWalls.filter((w) => !ids.has(w.id))
  design.addedOpenings = design.addedOpenings.filter((o) => !ids.has(o.wall))
}

/** Walls around an outline: those standing stay, the stretches missing are added; walls it now
 *  shares with another room (not its `own`) along their length become interior walls. */
function wallAround(lv: Level, design: Design, polygon: Vec2[], standing: readonly Wall[], own = new Set<string>()) {
  const { add, inner } = wallsFor(polygon, standing, () => `w_${uid()}`)
  lv.walls.push(...add)
  for (const w of [...lv.walls, ...design.addedWalls]) if (inner.includes(w.id) && !own.has(w.id)) { w.exterior = false; w.thickness = 0.1 }
  return add.map((w) => w.id)
}

/** The text of a .json file the agent handed over. */
async function jsonOf(a: Record<string, unknown>): Promise<string> {
  if (a.path) {
    const fs = await import('node:fs/promises'), st = await fs.stat(String(a.path)).catch(() => null)
    if (!st?.isFile() || !/\.json$/i.test(String(a.path)) || st.size > 64 << 20) throw new Error(`${a.path} is not a .json file under 64 MB`)
    return fs.readFile(String(a.path), 'utf8')
  }
  if (!a.data) throw new Error('give the file: path, or data')
  const s = String(a.data).replace(/^data:[^,]*,/, '').trim()
  return s.startsWith('{') ? s : Buffer.from(s, 'base64').toString('utf8')
}

// ---- the tools ---------------------------------------------------------------------------------
export const TOOLS: Tool[] = [
  // projects
  tool('list_projects', 'List projects', 'The projects in crib: id, name, number of levels.', {}, [], { read: true },
    async (_, p) => json({ projects: await p.list() })),

  tool('create_project', 'Create a project', 'A new project: empty (one level, no rooms yet), or a copy of another one, to try a variant. Returns its id.',
    { name: str('What to call it, e.g. "Flat on Rue Oberkampf".'), copy_from: str('A project id to copy, furniture, files and all.') }, ['name'], {},
    async (a, p) => {
      const id = await p.create(a.name, a.copy_from)
      return { text: `Created "${a.name}" (id ${id})${a.copy_from ? `, a copy of ${a.copy_from}` : '. Add rooms with add_room'}.`, data: { project: id } }
    }),

  tool('rename_project', 'Rename a project', 'Gives a project a new name. Its id stays.', { ...P, name: str('The new name.') }, ['project', 'name'], { idempotent: true },
    async (a, p) => { await p.rename(a.project, a.name); return { text: `Renamed to "${a.name}".`, data: { project: a.project, name: a.name } } }),

  tool('delete_project', 'Delete a project', 'Deletes a project and its files for good: undo cannot bring it back. Only when the person asked for it.',
    P, ['project'], { destructive: true, idempotent: true },
    async (a, p) => { await p.remove(a.project); return { text: `Deleted ${a.project}.`, data: { deleted: a.project } } }),

  tool('import_project', 'Import a project', 'A new project from a file: a crib .json (export format json) or an Apple RoomPlan scan (.json, from an iPhone or iPad with LiDAR).',
    { ...FILE('The .json file'), name: str('What to call it (default: the name in the file).') }, [], {},
    async (a, p) => {
      let file: { plan?: HousePlan; design?: Design }
      try { file = JSON.parse(await jsonOf(a)) } catch (e) { throw new Error(e instanceof SyntaxError ? 'that is not JSON' : (e as Error).message) }
      if (isRoomPlan(file)) {
        const scan = parseRoomPlan(file, { levelId: 'rdc' })
        if (!scan.walls.length) throw new Error(scan.notes[0] ?? 'this scan has no walls')
        const id = await p.create(a.name ?? 'Scan')
        await p.change(id, (plan, design) => {
          Object.assign(plan.levels[0], { walls: scan.walls, openings: scan.openings, rooms: nameRooms(scan.rooms) })
          design.items.push(...scan.items.map((i): DesignItem => ({ ...i, id: uid(), level: plan.levels[0].id })))
        })
        return { text: `Imported the scan as ${id}: ${plural(scan.rooms.length, 'room')}, ${plural(scan.items.length, 'piece')} of furniture.`, data: { project: id } }
      }
      if (!file.plan?.levels?.length) throw new Error('that is not a crib project: export format json makes one')
      const id = await p.import(a.name ?? file.plan.name ?? 'Imported', { plan: file.plan, design: file.design ?? ({} as Design) })
      return { text: `Imported as ${id}.`, data: { project: id } }
    }),

  tool('get_project', 'Read a project',
    'Everything on one level: rooms (id, name, type, area, bounds, outline), walls, doors and windows, stairs, furniture (id, piece, room, position, rotation, size), the project\'s own 3D models, problems (pieces overlapping, blocking a door, through a wall) and the furniture budget. Read it before editing, and after, to check.',
    { ...P, ...LEVEL }, ['project'], { read: true },
    async (a, p) => { const d = await p.read(a.project); return json(summary(d, a.project, levelOf(d.plan, a.level))) }),

  // building
  tool('add_room', 'Add a room',
    'A room, as a rectangle (x, y of its north-west corner, width east-west, depth north-south, in metres) or an outline. Walls are added around it where none stand yet, so rooms that touch share their wall: put the next room right against the last one (e.g. x = previous x + previous width).',
    {
      ...P, name: str('Its name, e.g. "Kitchen". The type is guessed from it when not given.'),
      type: str('What the room is.', { enum: ROOM_TYPES }),
      x: num('West edge, metres.'), y: num('North edge, metres.'),
      width: num('East-west size, metres.', { minimum: 0.5 }), depth: num('North-south size, metres.', { minimum: 0.5 }),
      outline: OUTLINE('Instead of a rectangle: the corners in order, [[x, y], ...], metres.'),
      walls: bool('Add walls around it (default true).'), ...LEVEL,
    }, ['project', 'name'], {},
    async (a, p) => {
      const outline: Vec2[] | null = a.outline ?? (['x', 'y', 'width', 'depth'].every((k) => typeof a[k] === 'number') ? rect(a.x, a.y, a.width, a.depth) : null)
      if (!outline) throw new Error('give x, y, width and depth, or an outline')
      if (polyArea(outline) < 0.5) throw new Error('that outline has no area: corners in order, at least 0.5 m²')
      const type: RoomType = a.type ?? typeFromLabel(a.name) ?? 'living', id = `r_${uid()}`
      const b = polyBounds(outline)
      let walls: string[] = [], warn: string[] = []
      await p.change(a.project, (plan, design, now) => {
        const level = levelOf(now.plan, a.level), lv = plan.levels.find((l) => l.id === level.id)!
        warn = roomsOf(now, level).flatMap((r) => {
          const c = polyBounds(r.polygon), o = Math.max(0, Math.min(b.maxX, c.maxX) - Math.max(b.minX, c.minX)) * Math.max(0, Math.min(b.maxY, c.maxY) - Math.max(b.minY, c.minY))
          return o > 0.1 ? [`overlaps ${r.name} by ${r2(o)} m²`] : []
        })
        lv.rooms.push({ id, name: a.name, type, polygon: outline.map(([x, y]) => [x, y]), floor: type === 'bathroom' || type === 'wc' || type === 'kitchen' ? 'tile' : 'parquet', wallColor: '#efeae2', ceiling: true })
        if (a.walls !== false) walls = wallAround(lv, design, outline, effectiveLevel(now.plan, now.design, level.id).walls)
      })
      return { text: `Added ${a.name} (${id}, ${type}, ${r2(polyArea(outline))} m²) with ${plural(walls.length, 'new wall')}.${warn.length ? ` Careful: it ${warn.join(', ')}.` : ''}`, data: { room: id, walls, warnings: warn } }
    }),

  tool('update_room', 'Change a room',
    'Renames a room or changes its type, floor or wall colour; reshapes it (a new rectangle or outline) or moves it (dx, dy: its walls, doors, windows and furniture go with it). Walls only this room used follow its new outline; walls it shares with a neighbour stay.',
    {
      ...P, room: ROOM('The room'), name: str('New name.'), type: str('New type.', { enum: ROOM_TYPES }),
      floor: str('Floor finish.', { enum: Object.keys(FLOOR_LABELS) }), wall_color: str('Wall colour, as #rrggbb.'),
      x: num('New west edge, metres (with y, width and depth).'), y: num('New north edge.'), width: num('New east-west size.', { minimum: 0.5 }), depth: num('New north-south size.', { minimum: 0.5 }),
      outline: OUTLINE('New corners in order, [[x, y], ...].'),
      dx: num('Move it east by this much (negative: west), metres.'), dy: num('Move it south by this much (negative: north), metres.'), ...LEVEL,
    }, ['project', 'room'], { idempotent: true },
    async (a, p) => {
      if (a.wall_color !== undefined && !COLOR.test(a.wall_color)) throw new Error('wall_color is a colour like #e8dfd0')
      const box = ['x', 'y', 'width', 'depth'].filter((k) => a[k] !== undefined)
      if (box.length && box.length < 4) throw new Error('a new rectangle needs x, y, width and depth')
      let room!: Room, lost = 0, added: string[] = []
      await p.change(a.project, (plan, design, now) => {
        const level = levelOf(now.plan, a.level), lv = plan.levels.find((l) => l.id === level.id)!
        room = pick(roomsOf(now, level), a.room, 'room')
        const r = lv.rooms.find((x) => x.id === room.id)!
        if (a.name) r.name = a.name
        if (a.type) r.type = a.type
        const o = (design.rooms[room.id] ??= {})
        if (a.name) delete o.name
        if (a.floor) o.floor = a.floor as FloorMaterialId
        if (a.wall_color) o.wallColor = a.wall_color
        const dx = a.dx ?? 0, dy = a.dy ?? 0, old = room.polygon
        const poly: Vec2[] | null = a.outline ?? (box.length ? rect(a.x, a.y, a.width, a.depth) : dx || dy ? old.map((q) => shift(q, dx, dy)) : null)
        if (!poly) return
        if (polyArea(poly) < 0.5) throw new Error('that outline has no area: corners in order, at least 0.5 m²')
        r.polygon = poly
        const eff = effectiveLevel(now.plan, now.design, level.id), others = level.rooms.filter((x) => x.id !== room.id)
        // the room's own walls: along its outline and no one else's. A move takes them along (doors
        // and windows included); a new shape keeps those still on it and rebuilds the rest.
        const own = new Set(eff.walls.filter((w) => onOutline(w, old) && !others.some((x) => onOutline(w, x.polygon))).map((w) => w.id))
        const moved = (w: Wall): Wall => (own.has(w.id) ? { ...w, from: shift(w.from, dx, dy), to: shift(w.to, dx, dy) } : w)
        const walls = eff.walls.map(moved)
        if (dx || dy) {
          for (const w of [...lv.walls, ...design.addedWalls]) if (own.has(w.id)) Object.assign(w, moved(w))
          for (const it of design.items) if (it.level === level.id && pointInPoly([it.position[0], it.position[2]], old)) { it.position[0] += dx; it.position[2] += dy }
        }
        const gone = new Set(walls.filter((w) => own.has(w.id) && !onOutline(w, poly)).map((w) => w.id))
        lost = eff.openings.filter((x) => gone.has(x.wall)).length
        dropWalls(plan as HousePlan, design as Design, gone)
        added = wallAround(lv, design, poly, walls.filter((w) => !gone.has(w.id)), own)
      })
      const shape = added.length || lost ? ` ${plural(added.length, 'new wall')}${lost ? `; ${openings(lost)} went with the old walls, add_opening puts them back` : ''}.` : ''
      return { text: `Updated ${a.name ?? room.name}.${shape}`, data: { room: room.id, walls: added, lostOpenings: lost } }
    }),

  tool('add_wall', 'Add a wall', 'A wall on its own, from one point to another: a partition, a low wall, a garden wall. Rooms get their walls from add_room; this is for the rest.',
    {
      ...P, from: point('One end, [x, y] in metres.'), to: point('The other end.'), thickness: num('Metres (default 0.1, outside walls 0.2).', { minimum: 0.03, maximum: 1 }),
      height: num('Metres (default: up to the ceiling).', { minimum: 0.3, maximum: 10 }), exterior: bool('An outside wall (default false).'), ...LEVEL,
    }, ['project', 'from', 'to'], {},
    async (a, p) => {
      const L = len({ from: a.from, to: a.to }), id = `w_${uid()}`
      if (L < 0.1) throw new Error('the two ends are less than 10 cm apart')
      await p.change(a.project, (plan, _, now) => {
        plan.levels.find((l) => l.id === levelOf(now.plan, a.level).id)!.walls
          .push({ id, from: a.from, to: a.to, thickness: a.thickness ?? (a.exterior ? 0.2 : 0.1), exterior: !!a.exterior, ...(a.height && { height: a.height }) })
      })
      return { text: `Added wall ${id}, ${r2(L)} m.`, data: { wall: id } }
    }),

  tool('update_wall', 'Change a wall', 'Moves a wall\'s ends (the room corners and other walls that meet it there follow), or changes its thickness, height or kind.',
    {
      ...P, wall: str('The wall id, from get_project.'), from: point('New first end, [x, y].'), to: point('New second end, [x, y].'),
      thickness: num('Metres.', { minimum: 0.03, maximum: 1 }), height: num('Metres.', { minimum: 0.3, maximum: 10 }), exterior: bool('An outside wall.'),
    }, ['project', 'wall'], { idempotent: true },
    async (a, p) => {
      let L = 0
      await p.change(a.project, (plan, design) => {
        const { wall: w, level } = wallIn(plan as HousePlan, design as Design, a.wall)
        L = len({ from: a.from ?? w.from, to: a.to ?? w.to })
        if (L < 0.1) throw new Error('the two ends would be less than 10 cm apart')
        if (a.thickness !== undefined) w.thickness = a.thickness
        if (a.height !== undefined) w.height = a.height
        if (a.exterior !== undefined) w.exterior = a.exterior
        const lv = plan.levels.find((l) => l.id === level)
        for (const [old, next] of [[[...w.from], a.from], [[...w.to], a.to]] as [Vec2, Vec2 | undefined][]) {
          if (!next || Math.hypot(old[0] - next[0], old[1] - next[1]) < 1e-9) continue
          // a corner is shared: the room outlines and the other walls that met there come along
          for (const pt of lv?.rooms.flatMap((r) => r.polygon) ?? []) if (Math.hypot(pt[0] - old[0], pt[1] - old[1]) < 0.02) { pt[0] = next[0]; pt[1] = next[1] }
          for (const o of [...(lv?.walls ?? []), ...design.addedWalls]) {
            if (o.id !== w.id) for (const end of ['from', 'to'] as const) if (Math.hypot(o[end][0] - old[0], o[end][1] - old[1]) < 0.02) o[end] = [next[0], next[1]]
          }
        }
        if (a.from) w.from = [a.from[0], a.from[1]]
        if (a.to) w.to = [a.to[0], a.to[1]]
      })
      return { text: `Updated wall ${a.wall} (${r2(L)} m).`, data: { wall: a.wall, length: r2(L) } }
    }),

  tool('add_opening', 'Add a door or window',
    'A door, window or other opening in the wall along one side of a room. A door between two rooms goes on the side they share. position runs from 0 (the west end of a north or south side, the north end of an east or west one) to 1; 0.5 is the middle.',
    {
      ...P, room: ROOM('The room'), side: str('Which side of the room.', { enum: SIDES }),
      type: str('What to put in (default door).', { enum: OPENINGS }), position: num('Where along that side, 0 to 1 (default 0.5).', { minimum: 0, maximum: 1 }),
      width: num('Width in metres (door 0.83, window 1.2, french 1.4, garage 2.4 unless given).', { minimum: 0.3, maximum: 6 }), ...LEVEL,
    }, ['project', 'room', 'side'], {},
    async (a, p) => {
      const type: OpeningType = a.type ?? 'door', size = { ...OPENING_SIZES[type], ...(a.width && { width: a.width }) }, id = `o_${uid()}`
      let room!: Room, wall = ''
      await p.change(a.project, (plan, design, now) => {
        const level = levelOf(now.plan, a.level), eff = effectiveLevel(now.plan, now.design, level.id)
        room = pick(roomsOf(now, level), a.room, 'room')
        const spot = openingSpot(room, a.side, a.position ?? 0.5, size.width, eff.walls, eff.openings)
        if (typeof spot === 'string') throw new Error(spot)
        const o = { id, wall: (wall = spot.wall.id), type, offset: spot.offset, ...size, exterior: spot.wall.exterior }
        if (level.walls.some((w) => w.id === wall)) plan.levels.find((l) => l.id === level.id)!.openings.push(o)
        else design.addedOpenings.push({ ...o, level: level.id })
      })
      return { text: `Added a ${type} (${id}, ${size.width} m) on the ${a.side} side of ${room.name}.`, data: { opening: id, wall } }
    }),

  tool('update_opening', 'Change a door or window', 'Slides a door or window along its wall, resizes it, or changes what it is.',
    {
      ...P, id: str('The door or window, from get_project.'), position: num('Where its middle goes along its wall, 0 (the wall\'s "from" end) to 1.', { minimum: 0, maximum: 1 }),
      type: str('What it is.', { enum: OPENINGS }), width: num('Metres.', { minimum: 0.3, maximum: 6 }), height: num('Metres.', { minimum: 0.3, maximum: 4 }),
      sill: num('Height of its bottom edge above the floor, metres.', { minimum: 0, maximum: 3 }),
    }, ['project', 'id'], { idempotent: true },
    async (a, p) => {
      let type = ''
      await p.change(a.project, (plan, design, now) => {
        const o = [...plan.levels.flatMap((l) => l.openings), ...design.addedOpenings].find((x) => x.id === a.id)
        if (!o) throw new Error(`no door or window ${a.id}: get_project lists them`)
        const { wall: w, level } = wallIn(now.plan, now.design, o.wall), L = len(w)
        if (a.type && a.type !== o.type) Object.assign(o, { type: a.type, height: OPENING_SIZES[a.type as OpeningType].height, sill: OPENING_SIZES[a.type as OpeningType].sill })
        for (const k of ['width', 'height', 'sill'] as const) if (a[k] !== undefined) o[k] = a[k]
        if (o.width > L) throw new Error(`its wall is ${r2(L)} m long: too short for ${o.width} m`)
        o.offset = r3(Math.min(L - o.width / 2, Math.max(o.width / 2, a.position !== undefined ? a.position * L : o.offset)))
        const hit = effectiveLevel(now.plan, now.design, level).openings.find((x) => x.id !== o.id && x.wall === o.wall && Math.abs(x.offset - o.offset) < (x.width + o.width) / 2)
        if (hit) throw new Error(`it would overlap ${hit.type} ${hit.id} on that wall`)
        type = o.type
      })
      return { text: `Updated ${type} ${a.id}.`, data: { opening: a.id } }
    }),

  tool('add_level', 'Add a level', 'A new storey on top of the others, empty. Returns its id, for the level argument of the other tools. add_stair joins it to the level below.',
    { ...P, name: str('Its name, e.g. "First floor".'), height: num('Floor to ceiling, metres (default: as the level below).', { minimum: 2, maximum: 6 }) }, ['project'], {},
    async (a, p) => {
      const id = `lvl_${uid()}`
      const d = await p.change(a.project, (plan) => {
        const top = plan.levels[plan.levels.length - 1]
        plan.levels.push({
          id, name: a.name ?? `Level ${plan.levels.length + 1}`, elevation: top ? top.elevation + top.height + top.slab : 0,
          height: a.height ?? top?.height ?? 2.5, slab: top?.slab ?? 0.2, rooms: [], walls: [], openings: [], stairs: [], floorHoles: [],
        })
      })
      return { text: `Added ${d.plan.levels.at(-1)!.name} (${id}).`, data: { level: id } }
    }),

  tool('update_level', 'Change a level', 'Renames a level or changes its ceiling height or floor thickness; the levels above move up or down with it.',
    { ...P, level: str('Level id or name.'), name: str('New name.'), height: num('Floor to ceiling, metres.', { minimum: 2, maximum: 6 }), slab: num('Thickness of the floor above it, metres.', { minimum: 0.05, maximum: 1 }) },
    ['project', 'level'], { idempotent: true },
    async (a, p) => {
      let name = ''
      await p.change(a.project, (plan, _, now) => {
        const l = plan.levels.find((x) => x.id === levelOf(now.plan, a.level).id)!
        if (a.name) l.name = a.name
        if (a.height !== undefined) l.height = a.height
        if (a.slab !== undefined) l.slab = a.slab
        name = l.name
        restack(plan as HousePlan)
      })
      return { text: `Updated ${name}.`, data: { level: a.level } }
    }),

  tool('add_stair', 'Add a stair', 'A straight flight from its foot to its top, climbing to the level above; that level gets the hole it comes up through. Its length sets how steep it is: about 3.5 m for a 2.5 m storey.',
    { ...P, from: point('The foot of the stair, [x, y].'), to: point('Where it arrives, [x, y].'), width: num('Metres (default 0.9).', { minimum: 0.6, maximum: 2.5 }), ...LEVEL },
    ['project', 'from', 'to'], {},
    async (a, p) => {
      let id = '', steps = 0
      await p.change(a.project, (plan, _, now) => {
        const level = levelOf(now.plan, a.level), i = now.plan.levels.indexOf(level)
        const s = drawStair(a.from, a.to, level, a.width ?? 0.9)
        if (!s) throw new Error('too short for a stair: at least 0.6 m')
        ;(plan.levels[i].stairs ??= []).push(s)
        if (plan.levels[i + 1]) (plan.levels[i + 1].floorHoles ??= []).push(stairwell(s, level))
        id = s.id; steps = s.steps
      })
      return { text: `Added stair ${id}, ${steps} steps.`, data: { stair: id, steps } }
    }),

  tool('trace_plan', 'Trace a floor plan',
    'Reads a floor-plan image (an estate agent\'s plan, an architect\'s drawing, a scan or a photo of one) and lays the level out from it: walls, rooms (typed and named) and doors and windows. It replaces what the level had (undo brings that back) and keeps the image under the plan in crib. Give the scale: building_width (the outside walls, east to west, in metres) or metres_per_pixel.',
    {
      ...P, ...FILE('The image (png, jpg, webp or gif)'), building_width: num('The building\'s real width, east to west, metres.', { minimum: 2, maximum: 200 }),
      metres_per_pixel: num('Or the scale: metres per pixel of the image.', { minimum: 0.0005, maximum: 1 }), ...LEVEL,
    }, ['project'], {},
    async (a, p) => {
      const { bytes, kind, name } = await fileOf(a, ['png', 'jpg', 'gif', 'webp'], 'a png, jpg, webp or gif image')
      const level = levelOf((await p.read(a.project)).plan, a.level)
      const drawing = await p.upload(a.project, 'drawings', `${(name.replace(/\.\w+$/, '') || 'plan').replace(/[^\w-]+/g, '-')}-${uid()}.${kind}`, bytes)
      const span = (ws: Wall[], k: 0 | 1) => { const v = ws.flatMap((w) => [w.from[k], w.to[k]]); return Math.max(...v) - Math.min(...v) }
      let mpp = a.metres_per_pixel ?? 0.01, r = await p.trace(a.project, drawing.id!, mpp)
      if (a.building_width && r.walls.length) {
        // the reader's thresholds are in metres: measure once, then read again at the real scale
        mpp *= a.building_width / Math.max(0.1, span(r.walls, 0))
        r = await p.trace(a.project, drawing.id!, mpp)
      }
      if (!r.walls.length) throw new Error('no walls found: check the scale, or the drawing may be too faint')
      const guess = guessRoomTypes({ ...level, ...r }, { exteriorWallIds: new Set(r.walls.filter((w) => w.exterior).map((w) => w.id)) })
      const rooms = nameRooms(r.rooms.map((room) => ({ ...room, type: guess[room.id]?.type ?? room.type })))
      await p.change(a.project, (plan) => {
        plan.drawings = [...plan.drawings.filter((x) => x.id !== drawing.id), { id: drawing.id!, name: drawing.name ?? 'plan', file: drawing.file, transform: { x: 0, y: 0, scale: mpp, rotation: 0, opacity: 0.6 } }]
        Object.assign(plan.levels.find((l) => l.id === level.id)!, { walls: r.walls, openings: r.openings, rooms })
      })
      const guessed = a.building_width || a.metres_per_pixel ? '' : ' No scale was given, so 1 pixel = 1 cm: if that size is wrong, undo and give building_width.'
      return {
        text: `Traced ${plural(r.walls.length, 'wall')}, ${plural(rooms.length, 'room')} (${rooms.map((x) => x.name).join(', ')}) and ${openings(r.openings.length)}; ${r2(span(r.walls, 0))} × ${r2(span(r.walls, 1))} m.${guessed} Check with get_project or snapshot.`,
        data: { walls: r.walls.length, rooms: rooms.map((x) => ({ id: x.id, name: x.name, type: x.type })), openings: r.openings.length, metresPerPixel: mpp },
      }
    }),

  tool('remove', 'Remove things', 'Removes furniture, rooms, walls (with their doors and windows), doors and windows, stairs, levels (with their furniture) or imported models (model:<id>, with the pieces made of them), by id: get_project lists them. A room\'s walls stay when the room goes: remove them too if they should.',
    { ...P, ...IDS }, ['project', 'ids'], { destructive: true, idempotent: true },
    async (a, p) => {
      const ids = new Set<string>(a.ids)
      await p.change(a.project, (plan, design, d) => {
        const known = new Set([...d.design.items.map((i) => i.id), ...d.design.addedWalls.map((w) => w.id), ...d.design.addedOpenings.map((o) => o.id),
          ...Object.keys(d.design.models ?? {}).map((k) => `model:${k}`),
          ...d.plan.levels.flatMap((l) => [l.id, ...[...l.rooms, ...l.walls, ...l.openings, ...(l.stairs ?? [])].map((x) => x.id)])])
        const unknown = [...ids].filter((i) => !known.has(i))
        if (unknown.length) throw new Error(`nothing has the id ${unknown.join(', ')}: get_project lists them`)
        if (d.plan.levels.every((l) => ids.has(l.id))) throw new Error('a project keeps at least one level')
        d.plan.levels.forEach((l, i) => {
          // a stair takes the hole it came up through with it
          const above = plan.levels[i + 1]
          for (const s of l.stairs ?? []) {
            if (!ids.has(s.id) || !above?.floorHoles) continue
            const hole = JSON.stringify(stairwell(s, l))
            above.floorHoles = above.floorHoles.filter((h) => JSON.stringify(h) !== hole)
          }
        })
        plan.levels = plan.levels.filter((l) => !ids.has(l.id))
        restack(plan as HousePlan)
        for (const l of plan.levels) {
          l.rooms = l.rooms.filter((r) => !ids.has(r.id))
          l.openings = l.openings.filter((o) => !ids.has(o.id))
          if (l.stairs) l.stairs = l.stairs.filter((s) => !ids.has(s.id))
        }
        design.items = design.items.filter((i) => !ids.has(i.id) && !ids.has(i.level) && !ids.has(i.catalog))
        design.addedWalls = design.addedWalls.filter((w) => !ids.has(w.level))
        design.addedOpenings = design.addedOpenings.filter((o) => !ids.has(o.id) && !ids.has(o.level))
        dropWalls(plan as HousePlan, design as Design, ids)
        for (const i of ids) { delete design.rooms[i]; delete design.walls[i]; delete design.openings[i]; if (i.startsWith('model:')) delete design.models?.[i.slice(6)] }
      })
      return { text: `Removed ${plural(ids.size, 'thing')}.`, data: { removed: [...ids] } }
    }),

  // furniture
  tool('find_furniture', 'Find furniture',
    'The furniture catalogue: piece id, name, category, size in metres (width × height × depth) and an estimated price in euros. Filter with words such as "sofa", "bed", "desk", "kitchen". The project\'s own 3D models are in get_project.',
    { query: str('Words to look for in names and categories. Everything when left out.') }, [], { read: true },
    async (a) => {
      const q = a.query ? norm(a.query).split(/\s+/) : []
      const all = CATALOG_LIST.filter((e) => !e.id.startsWith('model:')).map((e) => ({
        id: e.id, name: t(e.name), category: t(e.category), size: e.size, price: priceOf({ catalog: e.id }) || null,
      }))
      const hits = all.filter((e) => q.every((w) => norm(`${e.id} ${e.name} ${e.category}`).includes(w.replace(/s$/, ''))))
      return json({ pieces: hits.length ? hits : all })
    }),

  tool('place_furniture', 'Place furniture',
    'One or more pieces put where they fit best, the way the app does it: back to a wall (beds, sofas, wardrobes), free-standing (tables, rugs, chairs), clear of doors and of what is already there. Without a room, it goes in the biggest room of the kind it belongs in. Says when there is no space.',
    {
      ...P, piece: str('Catalogue id (find_furniture), an imported model (model:<id>) or a name, e.g. "sofa_3" or "Double bed 140".'), room: ROOM('Where'),
      count: { type: 'integer', description: 'How many (default 1, at most 12).', minimum: 1, maximum: 12 },
      width: num('Width in metres, when it should not be the catalogue size (e.g. a 2 m sofa).', { minimum: 0.2, maximum: 6 }),
      facing: str('Turn it towards the nearest window or door.', { enum: ['window', 'door'] }), ...LEVEL,
    }, ['project', 'piece'], {},
    async (a, p) => {
      let items: DesignItem[] = [], rooms: Room[] = [], id = ''
      await p.change(a.project, (_, design, now) => {
        id = pieceOf(a.piece) // after the project's own models joined the catalogue
        const level = levelOf(now.plan, a.level)
        if (!level.rooms.length) throw new Error('this level has no rooms yet: add_room first')
        rooms = roomsOf(now, level)
        const room = a.room ? pick(rooms, a.room, 'room') : undefined
        items = placeIn(now.plan, now.design, level.id, id, { roomId: room?.id, qty: a.count, width: a.width, face: a.facing }).map((i) => ({ ...i, id: uid() }))
        if (!items.length) throw new Error(`no space for ${nameOf(id)}${room ? ` in ${room.name}` : ''}: move or remove something, or try a smaller piece`)
        design.items.push(...items)
      })
      const placed = items.map((i) => describe(i, rooms)), where = placed[0].room
      const short = (a.count ?? 1) > items.length ? ` Only ${items.length} fitted.` : ''
      return { text: `Placed ${items.length} × ${nameOf(id)}${where ? ` in ${where}` : ''}.${short}`, data: { placed } }
    }),

  tool('update_furniture', 'Change furniture',
    'Moves, turns, resizes, recolours, renames or prices one piece, backs it against the nearest wall, or takes it to another level. rotation is the way its front faces, in degrees: 0 south, 90 east, 180 north, 270 west.',
    {
      ...P, id: str('The piece, from get_project.'), x: num('New x, metres.'), y: num('New y, metres.'), rotation: num('Facing, degrees.'),
      width: num('New width, metres.', { minimum: 0.1, maximum: 8 }), depth: num('New depth, metres.', { minimum: 0.1, maximum: 8 }), height: num('New height, metres.', { minimum: 0.05, maximum: 5 }),
      color: str('Colour, as #rrggbb.'), name: str('What to call it.'), price: num('What it costs, euros (instead of the estimate).', { minimum: 0 }), link: str('Where to buy it, a web address.'),
      against_wall: bool('Back it against the nearest wall (within 3 m), facing the room.'), level: str('Take it to this level (id or name), same spot.'),
    },
    ['project', 'id'], { idempotent: true },
    async (a, p) => {
      if (a.color !== undefined && !COLOR.test(a.color)) throw new Error('color is a colour like #8a6f55')
      if (a.link && !/^https?:\/\//i.test(a.link)) throw new Error('link is a web address: http(s)://...')
      const d = await p.change(a.project, (_, design, now) => {
        const i = design.items.find((x) => x.id === a.id), e = i && CATALOG[i.catalog]
        if (!i) throw new Error(`no piece ${a.id}: get_project lists them`)
        if (a.level) { const l = levelOf(now.plan, a.level); i.level = l.id; i.position[1] = l.elevation }
        if (a.x !== undefined) i.position[0] = a.x
        if (a.y !== undefined) i.position[2] = a.y
        if (a.rotation !== undefined) i.rotationY = Math.round(((a.rotation * Math.PI) / 180) * 1e4) / 1e4
        if (e) (['width', 'height', 'depth'] as const).forEach((k, n) => { if (a[k] !== undefined) i.scale[n] = r3(a[k] / e.size[n]) })
        if (a.color !== undefined) i.color = a.color
        if (a.price !== undefined) i.price = a.price
        for (const k of ['name', 'link'] as const) if (a[k] !== undefined) { if (a[k]) i[k] = a[k]; else delete i[k] }
        if (a.against_wall && e) {
          const s = snapToWall(effectiveLevel(now.plan, now.design, i.level).walls, i.position[0], i.position[2], e.size[2] * i.scale[2], 3)
          if (!s) throw new Error('no wall within 3 m of it')
          i.position[0] = s.position[0]; i.position[2] = s.position[1]; i.rotationY = s.rotationY
        }
      })
      const it = d.design.items.find((i) => i.id === a.id)!, level = d.plan.levels.find((l) => l.id === it.level) ?? d.plan.levels[0]
      const own = issues(d, level).filter((s) => s.includes(a.id))
      return { text: `Updated ${it.name ?? nameOf(it.catalog)}.${own.length ? ` Problems: ${own.join('; ')}.` : ''}`, data: { piece: describe(it, roomsOf(d, level)), problems: own } }
    }),

  tool('duplicate_furniture', 'Duplicate furniture', 'Copies pieces: beside the originals (dx, dy), or to the same spot on another level.',
    { ...P, ...IDS, dx: num('East of the original, metres (default 0.6).'), dy: num('South of the original, metres (default 0.6).'), level: str('Copy to this level instead (id or name).') },
    ['project', 'ids'], {},
    async (a, p) => {
      let copies: DesignItem[] = []
      const d = await p.change(a.project, (_, design, now) => {
        const src = now.design.items.filter((i) => a.ids.includes(i.id)), to = a.level ? levelOf(now.plan, a.level) : null
        const missing = a.ids.filter((x: string) => !src.some((i) => i.id === x))
        if (missing.length) throw new Error(`no piece ${missing.join(', ')}: get_project lists them`)
        copies = src.map((it): DesignItem => ({
          ...structuredClone(it), id: uid(), level: to?.id ?? it.level,
          position: to ? [it.position[0], to.elevation, it.position[2]] : [r3(it.position[0] + (a.dx ?? 0.6)), it.position[1], r3(it.position[2] + (a.dy ?? 0.6))],
        }))
        design.items.push(...copies)
      })
      const rooms = roomsOf(d, d.plan.levels.find((l) => l.id === copies[0].level) ?? d.plan.levels[0])
      return { text: `Copied ${plural(copies.length, 'piece')}.`, data: { placed: copies.map((c) => describe(c, rooms)) } }
    }),

  tool('furnish', 'Furnish rooms',
    'Furnishes a room from what its type needs (a kitchen run, a bed and wardrobe, a sofa, table and rug...), around what is already in it. Without a room: every room of the level that is still empty.',
    { ...P, room: ROOM('The room'), ...LEVEL }, ['project'], {},
    async (a, p) => {
      let items: DesignItem[] = [], rooms: Room[] = [], room: Room | undefined, skipped: string[] = []
      await p.change(a.project, (_, design, now) => {
        const level = levelOf(now.plan, a.level)
        rooms = roomsOf(now, level)
        room = a.room ? pick(rooms, a.room, 'room') : undefined
        const r = furnishIn(now.plan, now.design, level.id, room?.id)
        items = r.items.map((i) => ({ ...i, id: uid() }))
        skipped = r.skipped
        design.items.push(...items)
      })
      const list = (ids: string[]) => [...new Set(ids)].map(nameOf).join(', ')
      return {
        text: `${items.length ? `Added ${items.length} pieces (${list(items.map((i) => i.catalog))})` : 'Nothing added'}${room ? ` to ${room.name}` : ''}.${skipped.length ? ` No space for: ${list(skipped)}.` : ''}`,
        data: { placed: items.map((i) => describe(i, rooms)), skipped },
      }
    }),

  tool('apply_style', 'Apply a style', `Floors and wall colours from one style, for one room or the whole level (wet rooms get a tiled floor). Styles: ${ROOM_STYLES.map((s) => `${s.id} (${t(s.name)})`).join(', ')}.`,
    { ...P, style: str('The style.', { enum: ROOM_STYLES.map((s) => s.id) }), room: ROOM('Only this room'), ...LEVEL }, ['project', 'style'], { idempotent: true },
    async (a, p) => {
      const style = ROOM_STYLES.find((s) => s.id === a.style)!
      let n = 0
      await p.change(a.project, (_, design, now) => {
        const level = levelOf(now.plan, a.level), rooms = a.room ? [pick(roomsOf(now, level), a.room, 'room')] : level.rooms
        n = 0
        for (const r of rooms) { const o = styleFor(style, r.type); if (o) { design.rooms[r.id] = { ...design.rooms[r.id], ...o }; n++ } }
      })
      return { text: `${t(style.name)} style on ${plural(n, 'room')}.`, data: { style: style.id, rooms: n } }
    }),

  tool('import_model', 'Import a 3D model', 'A piece of furniture of the person\'s own, as a .glb file (from a shop, Sketchfab, Polycam, Blender). Its size is read from the file. Returns a piece id for place_furniture.',
    { ...P, ...FILE('The .glb file'), name: str('What to call it (default: the file name).') }, ['project'], {},
    async (a, p) => {
      const { bytes, name } = await fileOf(a, ['glb'], 'a .glb file (binary glTF)')
      const size = await measure(bytes), label = a.name ?? (name.replace(/\.glb$/i, '') || 'Model')
      const { file } = await p.upload(a.project, 'models', `${uid()}.glb`, bytes), id = uid()
      await p.change(a.project, (_, design) => { (design.models ??= {})[id] = { name: label, file, size } })
      return { text: `Imported ${label} (${size.join(' × ')} m) as piece model:${id}: place it with place_furniture.`, data: { piece: `model:${id}`, size } }
    }),

  // history
  tool('undo', 'Undo', 'Takes back the last change made through this connection. Refused when someone has edited the project since, so as not to lose their work.',
    P, ['project'], { destructive: true },
    async (a, p) => (await p.undo(a.project)
      ? { text: 'Undone.', data: { undone: true } }
      : { text: 'Nothing to undo: no change of yours is left, or the project was edited in crib since (undo it there).', data: { undone: false } })),

  tool('redo', 'Redo', 'Puts back what undo took back. Refused when the project changed since.', P, ['project'], {},
    async (a, p) => (await p.redo(a.project) ? { text: 'Redone.', data: { redone: true } } : { text: 'Nothing to redo.', data: { redone: false } })),

  // seeing and sharing
  tool('snapshot', 'See the project',
    'A picture of the project, to look at your work: plan (the drawing of one level), view (the 3D view) or render (photoreal, up to a minute). It comes from a browser that has the project open in crib; with open: true, crib opens in this machine\'s browser when none has.',
    {
      ...P, view: str('What to picture (default plan).', { enum: ['plan', 'view', 'render'] }), ...LEVEL,
      samples: { type: 'integer', description: 'For a render: more is smoother and slower (default 64).', minimum: 1, maximum: 2000 },
      open: bool('Open crib in the browser if no tab has the project.'),
    }, ['project'], { read: true },
    async (a, p) => {
      const d = await p.read(a.project), level = levelOf(d.plan, a.level), what = a.view ?? 'plan'
      try {
        const image = await p.ask(a.project, { what, level: level.id, samples: a.samples }, what === 'render' ? 75_000 : 30_000, a.open)
        return { text: `${d.plan.name}: ${what === 'plan' ? `plan of ${level.name}` : what === 'view' ? '3D view' : 'render'}.`, image }
      } catch (e) {
        if (!(e instanceof NoTab) || what !== 'plan') throw e
        // no browser: the drawing itself, which a model that reads SVG can still use
        return { text: `${e.message}. Meanwhile, the plan of ${level.name} as SVG.`, file: { uri: `crib://projects/${a.project}/${level.id}.svg`, mimeType: 'image/svg+xml', text: toSVG(d.plan, d.design, level.id) } }
      }
    }),

  tool('export', 'Export',
    'The project as a file: svg (plan drawing of one level), dxf (CAD), ifc (BIM: Revit, ArchiCAD), csv (furniture list with sizes and prices), sheet (a printable page to save as PDF: plans, furniture, budget), json (the whole project, which import_project reads back). From a browser that has the project open (open: true opens one): png (the 3D view), glb (3D model: Blender, SketchUp), usdz (AR on iPhone and iPad).',
    { ...P, format: str('File type.', { enum: ['svg', 'dxf', 'ifc', 'csv', 'sheet', 'json', 'png', 'glb', 'usdz'] }), ...LEVEL, open: bool('Open crib in the browser if no tab has the project (png, glb, usdz).') },
    ['project', 'format'], { read: true },
    async (a, p) => {
      const d = await p.read(a.project), level = levelOf(d.plan, a.level), f: string = a.format
      const uri = (ext: string) => `crib://projects/${a.project}/${a.project}.${ext}`
      if (f === 'png' || f === 'glb' || f === 'usdz') {
        const r = await p.ask(a.project, { what: f === 'png' ? 'view' : f }, 60_000, a.open)
        const ext = f === 'png' ? (r.mimeType === 'image/png' ? 'png' : 'jpg') : f
        return { text: `${d.plan.name}, ${ext.toUpperCase()}: ${Math.ceil((r.data.length * 3) / 4 / 1024)} KB.`, file: { uri: uri(ext), mimeType: r.mimeType, blob: r.data } }
      }
      const [text, mimeType, ext] = f === 'svg' ? [toSVG(d.plan, d.design, level.id), 'image/svg+xml', f]
        : f === 'dxf' ? [toDXF(d.plan, d.design), 'image/vnd.dxf', f] : f === 'ifc' ? [toIFC(d.plan, d.design), 'application/x-step', f]
          : f === 'csv' ? [inventoryCSV(inventory(d.plan, d.design)), 'text/csv', f] : f === 'sheet' ? [sheetHTML(d.plan, d.design), 'text/html', 'html']
            : [JSON.stringify({ plan: d.plan, design: d.design }), 'application/json', f]
      return { text: `${d.plan.name}, ${f.toUpperCase()}: ${Math.ceil(text.length / 1024)} KB.`, file: { uri: uri(ext), mimeType, text } }
    }),
]

/** Levels sit on top of each other: after a height changes or a level goes, they settle again. */
function restack(plan: HousePlan) {
  let y = plan.levels[0].elevation
  for (const l of plan.levels) { l.elevation = r3(y); y += l.height + l.slab }
}

/** What a model reads first: how crib's world works and how to build in it. */
export const INSTRUCTIONS = `crib designs homes: rooms, walls, doors and windows, stairs, furniture, finishes, in 2D and 3D. Whoever has the project open in crib sees your edits as you make them.
Units are metres. x grows east, y grows south; a room's x, y is its north-west corner.
To build a home: create_project, then add_room for each room, side by side so they share walls (a 5 × 4 m living room at 0,0 and a 3 × 4 m kitchen at 5,0); add_opening for the doors between rooms (on a side they share) and for windows and the front door (on outside sides); then furnish, or place_furniture piece by piece (find_furniture lists the catalogue); apply_style for floors and walls. From a floor-plan image instead: trace_plan.
Check with get_project: its "problems" lists pieces that overlap, block a door or go through a wall. Look at the result with snapshot. undo and redo step through your changes.`
