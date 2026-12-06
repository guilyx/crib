// What an agent can do in crib: the same edits as the app's panels and assistant, by the same code
// (layout, styles, structure, cad), as MCP tools. Plan metres: x grows east, y grows south.
import { CATALOG, CATALOG_LIST } from '../lib/catalog'
import { toDXF, toIFC, toSVG } from '../lib/cad'
import { checkLevel } from '../lib/clearance'
import { pointInPoly, polyArea, polyBounds } from '../lib/geometry'
import { t } from '../lib/i18n'
import { inventory, inventoryCSV } from '../lib/inventory'
import { furnishIn, placeIn } from '../lib/layout'
import { priceOf } from '../lib/prices'
import { typeFromLabel } from '../lib/roomtype'
import { effectiveLevel, OPENING_SIZES } from '../lib/structure'
import { FLOOR_LABELS, ROOM_STYLES, styleFor } from '../lib/styles'
import type { DesignItem, FloorMaterialId, HousePlan, Level, OpeningType, Room, RoomType, Vec2 } from '../lib/types'
import { openingSpot, rect, wallsFor, type Side } from './build'
import type { Docs, Projects } from './projects'

type Args = Record<string, any> // checked against inputSchema before a tool runs
type Schema = { type?: string; description?: string; enum?: readonly unknown[]; items?: Schema; minimum?: number; maximum?: number; minItems?: number; maxItems?: number }
export interface Out { text: string; data?: Record<string, unknown>; file?: { uri: string; mimeType: string; text: string } }
export interface Tool {
  name: string; title: string; description: string
  inputSchema: { type: 'object'; properties: Record<string, Schema>; required?: string[]; additionalProperties: false }
  annotations: { readOnlyHint: boolean; destructiveHint?: boolean; idempotentHint?: boolean; openWorldHint: false }
  run: (a: Args, p: Projects) => Promise<Out>
}

// ---- arguments ---------------------------------------------------------------------------------
const str = (description: string, more: Schema = {}): Schema => ({ type: 'string', description, ...more })
const num = (description: string, more: Schema = {}): Schema => ({ type: 'number', description, ...more })
const ROOM_TYPES: RoomType[] = ['living', 'kitchen', 'bedroom', 'bathroom', 'wc', 'corridor', 'storage', 'laundry', 'stairs', 'garage', 'outdoor']
const OPENINGS: OpeningType[] = ['door', 'window', 'french', 'garage', 'glassblock', 'hatch']
const SIDES: Side[] = ['north', 'south', 'east', 'west']
const P = { project: str('Project id, from list_projects or create_project.') }
const LEVEL = { level: str('Level id or name. The first level when left out.') }
const ROOM = (what: string) => str(`${what}: its id or its name.`)

const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim()
const r2 = (n: number) => Math.round(n * 100) / 100
const deg = (rad: number) => ((Math.round((rad * 180) / Math.PI) % 360) + 360) % 360
const uid = () => Math.random().toString(36).slice(2, 10)
const nameOf = (id: string) => t(CATALOG[id]?.name ?? id)

/** One of several things, by id or by name; an error listing the choices when it is neither. */
function pick<T extends { id: string; name: string }>(all: readonly T[], ref: string | undefined, what: string): T {
  const hit = all.find((x) => x.id === ref) ?? all.find((x) => norm(x.name) === norm(ref ?? ''))
  if (hit) return hit
  throw new Error(`no ${what} "${ref}". ${all.length ? `There are: ${all.map((x) => `${x.name} (${x.id})`).join(', ')}` : `There is no ${what} yet`}`)
}
const levelOf = (plan: HousePlan, ref?: string): Level => (ref ? pick(plan.levels, ref, 'level') : plan.levels[0])
const roomsOf = (d: Docs, level: Level): Room[] => level.rooms.map((r) => ({ ...r, name: d.design.rooms[r.id]?.name ?? r.name }))

/** A catalogue piece by id or name (English or French); suggestions when it is not one. */
function pieceOf(ref: string): string {
  if (CATALOG[ref]) return ref
  const q = norm(ref), hits = CATALOG_LIST.filter((e) => norm(e.name) === q || norm(t(e.name)) === q)
  if (hits.length) return hits[0].id
  const near = CATALOG_LIST.filter((e) => [e.id, e.name, t(e.name)].some((s) => norm(s).includes(q) || q.includes(norm(s)))).slice(0, 8)
  throw new Error(`no piece "${ref}" in the catalogue.${near.length ? ` Did you mean: ${near.map((e) => `${e.id} (${t(e.name)})`).join(', ')}?` : ' find_furniture lists them.'}`)
}

const describe = (it: Pick<DesignItem, 'id' | 'catalog' | 'name' | 'position' | 'rotationY' | 'scale'>, rooms: Room[]) => ({
  id: it.id, piece: it.catalog, name: it.name ?? nameOf(it.catalog),
  room: rooms.find((r) => pointInPoly([it.position[0], it.position[2]], r.polygon))?.name ?? null,
  x: r2(it.position[0]), y: r2(it.position[2]), rotation: deg(it.rotationY),
  size: CATALOG[it.catalog] ? CATALOG[it.catalog].size.map((v, i) => r2(v * it.scale[i])) : null,
})

/** What is wrong on a level (pieces overlapping, blocking a door, through a wall), in words. */
function issues(d: Docs, level: Level) {
  const name = (id?: string) => { const it = d.design.items.find((i) => i.id === id); return it ? `${it.name ?? nameOf(it.catalog)} (${it.id})` : id }
  return checkLevel(d.plan, d.design, level.id).map((i) =>
    i.kind === 'overlap' ? `${name(i.item)} overlaps ${name(i.other)}` : i.kind === 'door' ? `${name(i.item)} blocks a door` : `${name(i.item)} goes through a wall`)
}

const tool = (name: string, title: string, description: string, properties: Record<string, Schema>, required: string[],
  hints: { read?: boolean; destructive?: boolean; idempotent?: boolean }, run: Tool['run']): Tool => ({
  name, title, description, inputSchema: { type: 'object', properties, ...(required.length && { required }), additionalProperties: false },
  annotations: { readOnlyHint: !!hints.read, ...(!hints.read && { destructiveHint: !!hints.destructive, idempotentHint: !!hints.idempotent }), openWorldHint: false },
  run,
})
const json = (data: Record<string, unknown>): Out => ({ text: JSON.stringify(data), data })

// ---- the tools ---------------------------------------------------------------------------------
export const TOOLS: Tool[] = [
  tool('list_projects', 'List projects', 'The projects in crib: id, name, number of levels.', {}, [], { read: true },
    async (_, p) => json({ projects: await p.list() })),

  tool('create_project', 'Create a project', 'A new, empty project: one level, no rooms yet. Returns its id.',
    { name: str('What to call it, e.g. "Flat on Rue Oberkampf".') }, ['name'], {},
    async (a, p) => {
      const id = await p.create(a.name)
      return { text: `Created "${a.name}" (id ${id}). Add rooms with add_room.`, data: { project: id } }
    }),

  tool('get_project', 'Read a project',
    'Everything on one level: rooms (id, name, type, area, bounds, outline), walls, doors and windows, furniture (id, piece, room, position, rotation, size), problems (pieces overlapping, blocking a door, through a wall) and the furniture budget. Read it before editing, and after, to check.',
    { ...P, ...LEVEL }, ['project'], { read: true },
    async (a, p) => {
      const d = await p.read(a.project), level = levelOf(d.plan, a.level), eff = effectiveLevel(d.plan, d.design, level.id), rooms = roomsOf(d, level)
      const items = d.design.items.filter((i) => i.level === level.id)
      return json({
        id: a.project, name: d.plan.name, level: level.id,
        levels: d.plan.levels.map((l) => ({ id: l.id, name: l.name, elevation: l.elevation, height: l.height })),
        rooms: rooms.map((r) => {
          const b = polyBounds(r.polygon), o = d.design.rooms[r.id] ?? {}
          return { id: r.id, name: r.name, type: r.type, area: r2(polyArea(r.polygon)), bounds: { x: r2(b.minX), y: r2(b.minY), width: r2(b.maxX - b.minX), depth: r2(b.maxY - b.minY) },
            outline: r.polygon.map(([x, y]) => [r2(x), r2(y)]), floor: o.floor ?? r.floor, wallColor: o.wallColor ?? r.wallColor }
        }),
        walls: eff.walls.map((w) => ({ id: w.id, from: w.from.map(r2), to: w.to.map(r2), thickness: w.thickness, exterior: w.exterior })),
        openings: eff.openings.map((o) => {
          const w = eff.walls.find((x) => x.id === o.wall), L = w ? Math.hypot(w.to[0] - w.from[0], w.to[1] - w.from[1]) || 1 : 1
          const at = w ? [r2(w.from[0] + ((w.to[0] - w.from[0]) * o.offset) / L), r2(w.from[1] + ((w.to[1] - w.from[1]) * o.offset) / L)] : null
          return { id: o.id, type: o.type, wall: o.wall, at, width: o.width }
        }),
        furniture: items.map((i) => describe(i, rooms)),
        problems: issues(d, level),
        budget: Math.round(items.reduce((s, i) => s + priceOf(i), 0)),
      })
    }),

  tool('find_furniture', 'Find furniture',
    'The furniture catalogue: piece id, name, category, size in metres (width × depth × height) and an estimated price in euros. Filter with words such as "sofa", "bed", "desk", "kitchen".',
    { query: str('Words to look for in names and categories. Everything when left out.') }, [], { read: true },
    async (a) => {
      const q = a.query ? norm(a.query).split(/\s+/) : []
      const all = CATALOG_LIST.filter((e) => !e.id.startsWith('model:')).map((e) => ({
        id: e.id, name: t(e.name), category: t(e.category), size: e.size, price: priceOf({ catalog: e.id }) || null,
      }))
      const hits = all.filter((e) => q.every((w) => norm(`${e.id} ${e.name} ${e.category}`).includes(w.replace(/s$/, ''))))
      return json({ pieces: hits.length ? hits : all })
    }),

  tool('add_room', 'Add a room',
    'A room, as a rectangle (x, y of its north-west corner, width east-west, depth north-south, in metres) or an outline. Walls are added around it where none stand yet, so rooms that touch share their wall: put the next room right against the last one (e.g. x = previous x + previous width).',
    {
      ...P, name: str('Its name, e.g. "Kitchen". The type is guessed from it when not given.'),
      type: str('What the room is.', { enum: ROOM_TYPES }),
      x: num('West edge, metres.'), y: num('North edge, metres.'),
      width: num('East-west size, metres.', { minimum: 0.5 }), depth: num('North-south size, metres.', { minimum: 0.5 }),
      outline: { type: 'array', description: 'Instead of a rectangle: the corners in order, [[x, y], ...], metres.', minItems: 3, items: { type: 'array', items: { type: 'number' }, minItems: 2, maxItems: 2 } },
      walls: { type: 'boolean', description: 'Add walls around it (default true).' }, ...LEVEL,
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
        if (a.walls === false) return
        const { add, inner } = wallsFor(outline, effectiveLevel(now.plan, now.design, level.id).walls, () => `w_${uid()}`)
        lv.walls.push(...add)
        for (const w of [...lv.walls, ...design.addedWalls]) if (inner.includes(w.id)) { w.exterior = false; w.thickness = 0.1 }
        walls = add.map((w) => w.id)
      })
      return { text: `Added ${a.name} (${id}, ${type}, ${r2(polyArea(outline))} m²) with ${walls.length} new wall${walls.length === 1 ? '' : 's'}.${warn.length ? ` Careful: it ${warn.join(', ')}.` : ''}`, data: { room: id, walls, warnings: warn } }
    }),

  tool('update_room', 'Change a room', 'Rename a room, change its type, floor or wall colour.',
    {
      ...P, room: ROOM('The room'), name: str('New name.'), type: str('New type.', { enum: ROOM_TYPES }),
      floor: str('Floor finish.', { enum: Object.keys(FLOOR_LABELS) }), wall_color: str('Wall colour, as #rrggbb.'), ...LEVEL,
    }, ['project', 'room'], { idempotent: true },
    async (a, p) => {
      if (a.wall_color !== undefined && !/^#[0-9a-f]{6}$/i.test(a.wall_color)) throw new Error('wall_color is a colour like #e8dfd0')
      let room!: Room
      await p.change(a.project, (plan, design, now) => {
        room = pick(roomsOf(now, levelOf(now.plan, a.level)), a.room, 'room')
        const r = plan.levels.flatMap((l) => l.rooms).find((x) => x.id === room.id)!
        if (a.name) r.name = a.name
        if (a.type) r.type = a.type
        const o = (design.rooms[room.id] ??= {})
        if (a.name) delete o.name
        if (a.floor) o.floor = a.floor as FloorMaterialId
        if (a.wall_color) o.wallColor = a.wall_color
      })
      return { text: `Updated ${a.name ?? room.name}.`, data: { room: room.id } }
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

  tool('place_furniture', 'Place furniture',
    'One or more pieces put where they fit best, the way the app does it: back to a wall (beds, sofas, wardrobes), free-standing (tables, rugs, chairs), clear of doors and of what is already there. Without a room, it goes in the biggest room of the kind it belongs in. Says when there is no space.',
    {
      ...P, piece: str('Catalogue id (find_furniture) or name, e.g. "sofa_3" or "Double bed 140".'), room: ROOM('Where'),
      count: { type: 'integer', description: 'How many (default 1, at most 12).', minimum: 1, maximum: 12 },
      width: num('Width in metres, when it should not be the catalogue size (e.g. a 2 m sofa).', { minimum: 0.2, maximum: 6 }),
      facing: str('Turn it towards the nearest window or door.', { enum: ['window', 'door'] }), ...LEVEL,
    }, ['project', 'piece'], {},
    async (a, p) => {
      const id = pieceOf(a.piece)
      let items: DesignItem[] = [], rooms: Room[] = []
      await p.change(a.project, (_, design, now) => {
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

  tool('move_furniture', 'Move furniture', 'Moves, turns or resizes one piece. rotation is the way its front faces, in degrees: 0 south, 90 east, 180 north, 270 west.',
    { ...P, id: str('The piece, from get_project.'), x: num('New x, metres.'), y: num('New y, metres.'), rotation: num('Facing, degrees.'), width: num('New width, metres.', { minimum: 0.2, maximum: 6 }) },
    ['project', 'id'], { idempotent: true },
    async (a, p) => {
      const d = await p.change(a.project, (_, design) => {
        const i = design.items.find((x) => x.id === a.id)
        if (!i) throw new Error(`no piece ${a.id}: get_project lists them`)
        if (a.x !== undefined) i.position[0] = a.x
        if (a.y !== undefined) i.position[2] = a.y
        if (a.rotation !== undefined) i.rotationY = Math.round(((a.rotation * Math.PI) / 180) * 1e4) / 1e4
        if (a.width !== undefined && CATALOG[i.catalog]) i.scale[0] = Math.round((a.width / CATALOG[i.catalog].size[0]) * 1000) / 1000
      })
      const moved = d.design.items.find((i) => i.id === a.id)!, level = d.plan.levels.find((l) => l.id === moved.level) ?? d.plan.levels[0]
      const own = issues(d, level).filter((s) => s.includes(a.id))
      return { text: `Moved ${moved.name ?? nameOf(moved.catalog)}.${own.length ? ` Problems: ${own.join('; ')}.` : ''}`, data: { piece: describe(moved, roomsOf(d, level)), problems: own } }
    }),

  tool('remove', 'Remove things', 'Removes furniture, rooms, walls (with their doors and windows) or doors and windows, by id (get_project lists them). A room\'s walls stay when the room goes: remove them too if they should.',
    { ...P, ids: { type: 'array', description: 'The ids.', items: { type: 'string' }, minItems: 1 } }, ['project', 'ids'], { destructive: true, idempotent: true },
    async (a, p) => {
      const ids = new Set<string>(a.ids)
      await p.change(a.project, (plan, design, d) => {
        const known = new Set([...d.design.items.map((i) => i.id), ...d.design.addedWalls.map((w) => w.id), ...d.design.addedOpenings.map((o) => o.id),
          ...d.plan.levels.flatMap((l) => [...l.rooms, ...l.walls, ...l.openings].map((x) => x.id))])
        const unknown = [...ids].filter((i) => !known.has(i))
        if (unknown.length) throw new Error(`nothing has the id ${unknown.join(', ')}: get_project lists them`)
        const walls = new Set([...ids].filter((i) => plan.levels.some((l) => l.walls.some((w) => w.id === i)) || design.addedWalls.some((w) => w.id === i)))
        design.items = design.items.filter((i) => !ids.has(i.id))
        for (const l of plan.levels) {
          l.rooms = l.rooms.filter((r) => !ids.has(r.id))
          l.walls = l.walls.filter((w) => !ids.has(w.id))
          l.openings = l.openings.filter((o) => !ids.has(o.id) && !walls.has(o.wall))
        }
        design.addedWalls = design.addedWalls.filter((w) => !ids.has(w.id))
        design.addedOpenings = design.addedOpenings.filter((o) => !ids.has(o.id) && !walls.has(o.wall))
        for (const i of ids) { delete design.rooms[i]; delete design.walls[i]; delete design.openings[i] }
      })
      return { text: `Removed ${ids.size} thing${ids.size === 1 ? '' : 's'}.`, data: { removed: [...ids] } }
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
      return { text: `${t(style.name)} style on ${n} room${n === 1 ? '' : 's'}.`, data: { style: style.id, rooms: n } }
    }),

  tool('add_level', 'Add a level', 'A new storey on top of the others, empty. Returns its id, for the level argument of the other tools.',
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

  tool('undo', 'Undo', 'Takes back the last change made through this connection. Refused when someone has edited the project since, so as not to lose their work.',
    P, ['project'], { destructive: true },
    async (a, p) => (await p.undo(a.project)
      ? { text: 'Undone.', data: { undone: true } }
      : { text: 'Nothing to undo: no change of yours is left, or the project was edited in crib since (undo it there).', data: { undone: false } })),

  tool('export', 'Export', 'The project as a file: svg (plan drawing of one level), dxf (CAD), ifc (BIM: Revit, ArchiCAD), csv (furniture list with sizes and prices) or json (the whole project, which crib can import).',
    { ...P, format: str('File type.', { enum: ['svg', 'dxf', 'ifc', 'csv', 'json'] }), ...LEVEL }, ['project', 'format'], { read: true },
    async (a, p) => {
      const d = await p.read(a.project), level = levelOf(d.plan, a.level)
      const [text, mimeType] = a.format === 'svg' ? [toSVG(d.plan, d.design, level.id), 'image/svg+xml']
        : a.format === 'dxf' ? [toDXF(d.plan, d.design), 'image/vnd.dxf'] : a.format === 'ifc' ? [toIFC(d.plan, d.design), 'application/x-step']
          : a.format === 'csv' ? [inventoryCSV(inventory(d.plan, d.design)), 'text/csv'] : [JSON.stringify({ plan: d.plan, design: d.design }), 'application/json']
      return { text: `${d.plan.name}, ${a.format.toUpperCase()}: ${Math.ceil(text.length / 1024)} KB.`, file: { uri: `crib://projects/${a.project}/${a.project}.${a.format}`, mimeType, text } }
    }),
]

export const INSTRUCTIONS = `crib designs homes: rooms, walls, doors and windows, furniture, finishes, in 2D and 3D. Whoever has the project open in crib sees your edits as you make them.
Units are metres. x grows east, y grows south; a room's x, y is its north-west corner.
To build a home: create_project, then add_room for each room, side by side so they share walls (a 5 × 4 m living room at 0,0 and a 3 × 4 m kitchen at 5,0); add_opening for the doors between rooms (on a side they share) and for windows and the front door (on outside sides); then furnish, or place_furniture piece by piece (find_furniture lists the catalogue); apply_style for floors and walls.
Check with get_project: its "problems" lists pieces that overlap, block a door or go through a wall. undo takes back your last change.`
