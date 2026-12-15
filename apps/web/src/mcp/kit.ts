// What the tools share: argument schemas, finding things by id or name, describing them in words.
import { CATALOG, CATALOG_LIST } from '../lib/catalog'
import { checkLevel } from '../lib/clearance'
import { adviseLevel } from '../lib/comfort'
import { pointInPoly } from '../lib/geometry'
import { t } from '../lib/i18n'
import type { DesignItem, HousePlan, Level, Room } from '../lib/types'
import type { Docs, Projects } from './projects'

export type Args = Record<string, any> // checked against inputSchema before a tool runs
export type Schema = { type?: string; description?: string; enum?: readonly unknown[]; items?: Schema; minimum?: number; maximum?: number; minItems?: number; maxItems?: number }
export interface Out {
  text: string; data?: Record<string, unknown>
  /** a picture for the model to look at */
  image?: { data: string; mimeType: string }
  /** a file: text, or base64 in blob */
  file?: { uri: string; mimeType: string; text?: string; blob?: string }
}
export interface Tool {
  name: string; title: string; description: string
  inputSchema: { type: 'object'; properties: Record<string, Schema>; required?: string[]; additionalProperties: false }
  annotations: { readOnlyHint: boolean; destructiveHint?: boolean; idempotentHint?: boolean; openWorldHint: false }
  run: (a: Args, p: Projects) => Promise<Out>
}

export const tool = (name: string, title: string, description: string, properties: Record<string, Schema>, required: string[],
  hints: { read?: boolean; destructive?: boolean; idempotent?: boolean }, run: Tool['run']): Tool => ({
  name, title, description, inputSchema: { type: 'object', properties, ...(required.length && { required }), additionalProperties: false },
  annotations: { readOnlyHint: !!hints.read, ...(!hints.read && { destructiveHint: !!hints.destructive, idempotentHint: !!hints.idempotent }), openWorldHint: false },
  run,
})
export const json = (data: Record<string, unknown>): Out => ({ text: JSON.stringify(data), data })

// ---- arguments ---------------------------------------------------------------------------------
export const str = (description: string, more: Schema = {}): Schema => ({ type: 'string', description, ...more })
export const num = (description: string, more: Schema = {}): Schema => ({ type: 'number', description, ...more })
export const bool = (description: string): Schema => ({ type: 'boolean', description })
export const point = (description: string): Schema => ({ type: 'array', description, items: { type: 'number' }, minItems: 2, maxItems: 2 })
export const P = { project: str('Project id, from list_projects or create_project.') }
export const LEVEL = { level: str('Level id or name. The first level when left out.') }
export const ROOM = (what: string) => str(`${what}: its id or its name.`)
/** A file the agent hands over: a path on the machine running crib, or the bytes. */
export const FILE = (what: string) => ({
  path: str(`${what}: its path on the machine running crib.`),
  data: str(`Or ${what.toLowerCase()} itself, base64 (a data: URL works too).`),
})

// ---- numbers -----------------------------------------------------------------------------------
export const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim()
export const r2 = (n: number) => Math.round(n * 100) / 100
export const r3 = (n: number) => Math.round(n * 1000) / 1000
export const deg = (rad: number) => ((Math.round((rad * 180) / Math.PI) % 360) + 360) % 360
export const uid = () => Math.random().toString(36).slice(2, 10)
export const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`
export const nameOf = (id: string) => t(CATALOG[id]?.name ?? id)

// ---- finding things ----------------------------------------------------------------------------
/** One of several things, by id or by name; an error listing the choices when it is neither. */
export function pick<T extends { id: string; name: string }>(all: readonly T[], ref: string | undefined, what: string): T {
  const hit = all.find((x) => x.id === ref) ?? all.find((x) => norm(x.name) === norm(ref ?? ''))
  if (hit) return hit
  throw new Error(`no ${what} "${ref}". ${all.length ? `There are: ${all.map((x) => `${x.name} (${x.id})`).join(', ')}` : `There is no ${what} yet`}`)
}
export const levelOf = (plan: HousePlan, ref?: string): Level => (ref ? pick(plan.levels, ref, 'level') : plan.levels[0])
export const roomsOf = (d: Docs, level: Level): Room[] => level.rooms.map((r) => ({ ...r, name: d.design.rooms[r.id]?.name ?? r.name }))
/** The level a thing (wall, opening, room, stair) is on. */
export const levelWith = (plan: HousePlan, id: string) =>
  plan.levels.find((l) => [...l.walls, ...l.openings, ...l.rooms, ...(l.stairs ?? [])].some((x) => x.id === id))

/** A catalogue piece by id or name (English or French); suggestions when it is not one. */
export function pieceOf(ref: string): string {
  if (CATALOG[ref]) return ref
  const q = norm(ref), hits = CATALOG_LIST.filter((e) => norm(e.name) === q || norm(t(e.name)) === q)
  if (hits.length) return hits[0].id
  const near = CATALOG_LIST.filter((e) => [e.id, e.name, t(e.name)].some((s) => norm(s).includes(q) || q.includes(norm(s)))).slice(0, 8)
  throw new Error(`no piece "${ref}" in the catalogue.${near.length ? ` Did you mean: ${near.map((e) => `${e.id} (${t(e.name)})`).join(', ')}?` : ' find_furniture lists them.'}`)
}

export const describe = (it: Pick<DesignItem, 'id' | 'catalog' | 'name' | 'position' | 'rotationY' | 'scale' | 'color'>, rooms: Room[]) => ({
  id: it.id, piece: it.catalog, name: it.name ?? nameOf(it.catalog),
  room: rooms.find((r) => pointInPoly([it.position[0], it.position[2]], r.polygon))?.name ?? null,
  x: r2(it.position[0]), y: r2(it.position[2]), rotation: deg(it.rotationY),
  size: CATALOG[it.catalog] ? CATALOG[it.catalog].size.map((v, i) => r2(v * it.scale[i])) : null,
  ...(it.color && { color: it.color }),
})

/** What is wrong on a level (pieces overlapping, blocking a door, through a wall), in words. */
export function issues(d: Docs, level: Level) {
  const name = (id?: string) => { const it = d.design.items.find((i) => i.id === id); return it ? `${it.name ?? nameOf(it.catalog)} (${it.id})` : id }
  const cm = (v?: number) => `${Math.round((v ?? 0) * 100)} cm`
  return [...checkLevel(d.plan, d.design, level.id), ...adviseLevel(d.plan, d.design, level.id)].map((i) =>
    i.kind === 'walkway' ? `advice: ${name(i.item)} leaves a walkway only ${cm(i.value)} wide (60 cm minimum, 75 comfortable)`
    : i.kind === 'front' ? `advice: ${name(i.item)} cannot open fully, ${i.other?.startsWith('wall:') ? 'a wall' : name(i.other)} is less than 50 cm in front of it`
    : i.kind === 'tv' ? `advice: ${name(i.other)} is ${cm(i.value)} from ${name(i.item)}, ${(i.value ?? 0) < 1.5 ? 'too close' : 'too far'} for its screen`
    : i.kind === 'overlap' ? `${name(i.item)} overlaps ${name(i.other)}` : i.kind === 'door' ? `${name(i.item)} blocks a door` : `${name(i.item)} goes through a wall`)
}

// ---- files -------------------------------------------------------------------------------------
const MAGIC: [string, number[], number][] = [
  ['png', [0x89, 0x50, 0x4e, 0x47], 0], ['jpg', [0xff, 0xd8, 0xff], 0], ['gif', [0x47, 0x49, 0x46, 0x38], 0],
  ['webp', [0x57, 0x45, 0x42, 0x50], 8], ['glb', [0x67, 0x6c, 0x54, 0x46], 0],
]
/** What a file is, from its first bytes. */
export const kindOf = (b: Uint8Array) => MAGIC.find(([, m, at]) => m.every((x, i) => b[at + i] === x))?.[0] ?? null

/** The bytes of a file the agent handed over, checked to be one of `kinds`: only those are read, so
 *  a path cannot be used to send anything else on this machine anywhere. */
export async function fileOf(a: Args, kinds: string[], what: string): Promise<{ bytes: Uint8Array; kind: string; name: string }> {
  let bytes: Uint8Array, name = ''
  if (a.path) {
    const fs = await import('node:fs/promises'), path = await import('node:path')
    const st = await fs.stat(a.path).catch(() => null)
    if (!st?.isFile()) throw new Error(`no file at ${a.path}`)
    if (st.size > 64 << 20) throw new Error(`${a.path} is over 64 MB`)
    const fh = await fs.open(a.path)
    try {
      const head = new Uint8Array(12)
      await fh.read(head, 0, 12, 0)
      if (!kinds.includes(kindOf(head) ?? '')) throw new Error(`${a.path} is not ${what}`)
      bytes = new Uint8Array(await fh.readFile())
    } finally { await fh.close() }
    name = path.basename(a.path)
  } else if (a.data) {
    bytes = Uint8Array.from(Buffer.from(String(a.data).replace(/^data:[^,]*,/, ''), 'base64'))
  } else throw new Error(`give ${what}: path, or data`)
  const kind = kindOf(bytes)
  if (!kind || !kinds.includes(kind)) throw new Error(`that is not ${what}`)
  return { bytes, kind, name }
}
