// What an agent can read without calling a tool (resources) and the briefs a person can start it with
// (prompts): the other two thirds of MCP.
import { toSVG } from '../lib/cad'
import { CATALOG_LIST } from '../lib/catalog'
import { t } from '../lib/i18n'
import { priceOf } from '../lib/prices'
import { ROOM_STYLES } from '../lib/styles'
import { levelOf } from './kit'
import type { Projects } from './projects'
import { summary } from './tools'

export interface Contents { uri: string; mimeType: string; text: string }

export const TEMPLATES = [
  { uriTemplate: 'crib://projects/{project}', name: 'project', title: 'A project', description: 'Every level of a project: rooms, walls, doors and windows, stairs, furniture, problems, budget.', mimeType: 'application/json' },
  { uriTemplate: 'crib://projects/{project}/{level}.svg', name: 'plan', title: 'A plan drawing', description: 'One level drawn at 1:50, white paper and dark ink.', mimeType: 'image/svg+xml' },
]

export async function listResources(p: Projects) {
  return [
    { uri: 'crib://catalog', name: 'catalog', title: 'Furniture catalogue', description: 'Every piece: id, name, category, size in metres, price in euros.', mimeType: 'application/json' },
    ...(await p.list()).map((x) => ({ uri: `crib://projects/${x.id}`, name: x.id, title: x.name, description: `${x.levels} level${x.levels === 1 ? '' : 's'}`, mimeType: 'application/json' })),
  ]
}

/** The resource at `uri`; null when there is none. */
export async function readResource(p: Projects, uri: string): Promise<Contents | null> {
  if (uri === 'crib://catalog') {
    const pieces = CATALOG_LIST.filter((e) => !e.id.startsWith('model:')).map((e) => ({ id: e.id, name: t(e.name), category: t(e.category), size: e.size, price: priceOf({ catalog: e.id }) || null }))
    return { uri, mimeType: 'application/json', text: JSON.stringify({ pieces }) }
  }
  const m = /^crib:\/\/projects\/([^/]+)(?:\/([^/]+)\.svg)?$/.exec(uri)
  if (!m) return null
  const id = decodeURIComponent(m[1]), d = await p.read(id).catch(() => null)
  if (!d) return null
  if (m[2]) {
    const level = (() => { try { return levelOf(d.plan, decodeURIComponent(m[2])) } catch { return null } })()
    return level && { uri, mimeType: 'image/svg+xml', text: toSVG(d.plan, d.design, level.id) }
  }
  return { uri, mimeType: 'application/json', text: JSON.stringify({ levels: d.plan.levels.map((l) => summary(d, id, l)) }) }
}

// ---- prompts -----------------------------------------------------------------------------------
type Arg = { name: string; description: string; required?: boolean }
interface Prompt { name: string; title: string; description: string; arguments: Arg[]; text: (a: Record<string, string>) => string }

const CHECK = 'Then check with get_project: fix every problem it lists (pieces overlapping, blocking a door, through a wall). Look at the result with snapshot (plan, then view) and fix what looks wrong. End with a short summary: rooms and sizes, what is in them, the furniture budget.'

export const PROMPTS: Prompt[] = [
  {
    name: 'design_home', title: 'Design a home', description: 'From a description to a furnished home in crib.',
    arguments: [{ name: 'brief', description: 'What the home should be: rooms, sizes, style, budget, who lives there.', required: true }],
    text: (a) => `Design this home in crib:\n\n${a.brief}\n\nCreate a project. Lay the rooms out side by side with add_room so they share walls, at sensible sizes for their use; a hall or corridor joins them when there are more than a few. Add a door between rooms that connect, a front door, and windows on outside walls (none in a WC or storage). Furnish every room (furnish, then place_furniture for anything the brief asks for), and give it a style with apply_style (${ROOM_STYLES.map((s) => s.id).join(', ')}). ${CHECK}`,
  },
  {
    name: 'trace_floor_plan', title: 'Trace a floor plan', description: 'From a floor-plan image to a furnished project.',
    arguments: [
      { name: 'image', description: 'The image file\'s path on this machine.', required: true },
      { name: 'width', description: 'The building\'s real width, east to west, in metres, if known.' },
    ],
    text: (a) => `Turn the floor plan at ${a.image} into a crib project. Create a project named after it and trace it with trace_plan${a.width ? ` (building_width ${a.width})` : ''}. Read it back with get_project: if the rooms' sizes look wrong for a home, undo and trace again with a better scale. Rename rooms whose type was guessed wrong with update_room, then furnish them. ${CHECK}`,
  },
  {
    name: 'furnish_room', title: 'Furnish a room', description: 'Furnish and style one room of a project.',
    arguments: [
      { name: 'project', description: 'The project id.', required: true },
      { name: 'room', description: 'The room, by name or id.', required: true },
      { name: 'wishes', description: 'Style, budget, pieces it must have.' },
    ],
    text: (a) => `In crib project ${a.project}, furnish ${a.room}${a.wishes ? `: ${a.wishes}` : ''}. Read the room with get_project first (its size, doors, windows, what is already there). Use furnish, place_furniture and update_furniture; find_furniture lists the catalogue with prices. Keep the doors clear and walkways about 80 cm wide. ${CHECK}`,
  },
]

export function getPrompt(name: unknown, args: Record<string, unknown> = {}) {
  const p = PROMPTS.find((x) => x.name === name)
  if (!p) return null
  const missing = p.arguments.filter((x) => x.required && !args[x.name]).map((x) => x.name)
  if (missing.length) throw new Error(`missing argument ${missing.join(', ')}`)
  const a = Object.fromEntries(Object.entries(args).map(([k, v]) => [k, String(v)]))
  return { description: p.description, messages: [{ role: 'user', content: { type: 'text', text: p.text(a) } }] }
}
