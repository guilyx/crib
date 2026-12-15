// The assistant's grammar: a sentence, in French or English, read into one of crib's own edits.
// No model needed for the usual asks ("canapé 2 m face à la fenêtre", "furnish the bedroom",
// "export pdf"). A local model may read the rest, but only into these same commands, which are
// checked here again: it can do what the buttons do, nothing else.
import { CATALOG, CATALOG_LIST } from './catalog'
import { english } from './i18n'
import { typeFromLabel } from './roomtype'
import { ROOM_STYLES } from './styles'
import type { RoomType } from './types'

export const MODES = ['tour', 'design', 'plan', 'capture'] as const
export const FORMATS = ['pdf', 'glb', 'usdz', 'dxf', 'ifc', 'png', 'svg'] as const
export type Command =
  | { do: 'add'; item: string; qty?: number; room?: string; width?: number; face?: 'window' | 'door' }
  | { do: 'remove'; item: string; room?: string }
  | { do: 'furnish'; room?: string }
  | { do: 'style'; style: string; room?: string }
  | { do: 'go'; room: string }
  | { do: 'mode'; mode: (typeof MODES)[number] }
  | { do: 'export'; format: (typeof FORMATS)[number] }
  | { do: 'undo' } | { do: 'redo' }

/** What the sentence may refer to: the rooms of the level shown, the user's own models. */
export interface Context { rooms: { id: string; name: string; type: RoomType }[]; models?: { id: string; name: string }[] }

const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
/** lower case, no accents or punctuation, plurals made singular: "Deux Chaises !" → "deux chaise" */
const words = (s: string) => ` ${fold(s).replace(/[^a-z0-9]+/g, ' ').trim().split(' ').map((w) => (w.length > 3 && /[sx]$/.test(w) ? w.slice(0, -1) : w)).join(' ')} `
const has = (text: string, phrase: string) => phrase.trim() !== '' && text.includes(` ${phrase.trim()} `)

/** Generic words, and the pieces they may mean, the usual one first. */
const KINDS: [RegExp, string[]][] = [
  [/ (canape|sofa|couch) /, ['sofa_3', 'sofa_2', 'sofa_corner']],
  [/ (lit|bed) /, ['bed_double', 'bed_single', 'bed_queen', 'bed_king']],
  [/ (table) /, ['dining_table', 'dining_table_round', 'coffee_table']],
  [/ (chaise|chair) /, ['dining_chair']],
  [/ (armoire|wardrobe|penderie) /, ['wardrobe_2', 'wardrobe_3']],
  [/ (tapi|rug|carpet) /, ['rug', 'rug_round']],
  [/ (tele|tv|television) /, ['tv_unit']],
  [/ (frigo|fridge) /, ['fridge']],
  [/ (suspension|pendant) /, ['pendant']], [/ (lustre|chandelier) /, ['chandelier']], [/ (applique|sconce) /, ['wall_sconce']], [/ (spot|spotlight) /, ['ceiling_spot']],
  [/ (ruban led|led strip|led) /, ['led_strip']], [/ (néon|neon) /, ['neon_sign']], [/ (lampe de bureau|desk lamp) /, ['desk_lamp']], [/ (lampe à poser|lampe de chevet|table lamp|bedside lamp) /, ['table_lamp']],
  [/ (lampe|lamp|lampadaire) /, ['floor_lamp']],
  [/ (bureau|desk) /, ['desk']],
  [/ (etagere|shelf|shelve|bibliotheque|bookcase) /, ['bookshelf', 'shelving']],
  [/ (claustra|partition|divider|room divider|separation|cloison bois) /, ['slat_partition']],
  [/ (taboret|desserte) /, ['taboret']],
  [/ (chevalet|easel|cavalletto) /, ['easel']],
  [/ (plante|plant) /, ['plant']],
  [/ (tabouret|stool) /, ['bar_stool']],
]
const NUMBERS: Record<string, number> = { un: 1, une: 1, a: 1, an: 1, one: 1, deu: 2, two: 2, troi: 3, three: 3, quatre: 4, four: 4, cinq: 5, five: 5, six: 6, huit: 8, eight: 8 }

/** The catalogue piece a sentence names, and the words that named it: the longest full name, else a
 *  generic word (a sofa, a bed), the size closest to `width` when one is given. */
function findItem(text: string, ctx: Context, width?: number): [string, string] | undefined {
  let best: [string, string] | undefined
  const names = [...CATALOG_LIST.map((e) => [e.id, e.name] as const), ...(ctx.models ?? []).map((m) => [`model:${m.id}`, m.name] as const)]
  for (const [id, name] of names) {
    for (const n of [name, english(name) ?? '']) for (const p of [words(n), words(n.replace(/\d+[\d.,×x ]*/g, ''))]) {
      if (has(text, p) && p.length > (best?.[1].length ?? 0)) best = [id, p]
    }
  }
  if (best) return best
  const kind = KINDS.find(([re]) => re.test(text))
  if (!kind) return undefined
  const ids = kind[1], said = ` ${kind[0].exec(text)?.[1]} `
  return [width ? ids.reduce((a, b) => (Math.abs(CATALOG[b].size[0] - width) < Math.abs(CATALOG[a].size[0] - width) ? b : a)) : ids[0], said]
}

/** A room by name, else by kind: anywhere if `loose` ("furnish the kitchen"), else only after a
 *  preposition (in "ajoute un bureau dans la chambre", the "bureau" is a desk, not an office). */
function findRoom(text: string, ctx: Context, loose = false): string | undefined {
  let best: string | undefined, len = 0
  for (const r of ctx.rooms) { const p = words(r.name); if (has(text, p) && p.length > len) { best = r.id; len = p.length } }
  if (best) return best
  const tail = loose ? text : / (dans|in|into|au|a la|a l|to the|en) (.*)/.exec(text)?.[2]
  const type = tail ? typeFromLabel(tail) : null
  return type ? ctx.rooms.find((r) => r.type === type)?.id : undefined
}

/** A command from a sentence, or null if it is not one this grammar knows. */
export function parse(sentence: string, ctx: Context): Command | null {
  const raw = fold(sentence)
  // sizes before punctuation goes: "2 m", "1,8 m", "2m20", "200 cm"
  let width: number | undefined
  const size = /(\d+(?:[.,]\d+)?)\s*(cm|m|metres?|meters?)(?![a-z])\s*(\d{1,2}\b)?/.exec(raw)
  if (size) width = (parseFloat(size[1].replace(',', '.')) / (size[2] === 'cm' ? 100 : 1)) + (size[3] ? +size[3] / 100 : 0)
  const text = words(size ? raw.replace(size[0], ' ') : raw)
  const verb = (re: RegExp) => re.test(text)

  if (verb(/^ (annule|undo|defai|ctrl z)/)) return { do: 'undo' }
  if (verb(/^ (retabli|redo|refai)/)) return { do: 'redo' }
  if (verb(/ (export|telecharge|download|imprime|print|save a|enregistre)/) || verb(/ (pdf|glb|usdz|dxf|ifc|png|svg) /)) {
    const f: [RegExp, (typeof FORMATS)[number]][] = [[/ (pdf|fiche|sheet|imprime|print) /, 'pdf'], [/ (usdz|ar|realite augmentee|augmented) /, 'usdz'],
      [/ (dxf|autocad|cad|dao) /, 'dxf'], [/ (ifc|bim|revit|archicad) /, 'ifc'], [/ (svg|plan) /, 'svg'], [/ (png|image|photo|capture|screenshot) /, 'png'], [/ (glb|3d|blender|model|modele) /, 'glb']]
    const format = f.find(([re]) => re.test(text))?.[1]
    if (format) return { do: 'export', format }
  }
  const room = findRoom(text, ctx), near = findRoom(text, ctx, true)
  if (near && verb(/ (va|vais|aller|allon|go|take me|emmene|visite|visit|walk|teleporte?|montre|show me) /) && !verb(/ (ajoute|add|meuble|furnish) /)) return { do: 'go', room: near }
  const style = ROOM_STYLES.find((s) => has(text, words(s.name)) || has(text, words(english(s.name) ?? s.name)) || has(text, ` ${s.id} `))
  if (style && verb(/ (style|ambiance|look|deco|decore|decorate|theme|mets|passe|make|en|in) /)) return { do: 'style', style: style.id, ...(room && { room }) }
  if (verb(/ (meuble|meubler|amenage|amenager|furnish|fill|remplis) /) && !verb(/ (ajoute|add|mets|place|pose|put) /) && !findItem(text.replace(/ meuble /, ' '), ctx)) return { do: 'furnish', ...(near && { room: near }) }
  if (verb(/ (supprime|enleve|retire|efface|vire|delete|remove|get rid|take out) /)) {
    const item = findItem(text, ctx)?.[0]
    return item ? { do: 'remove', item, ...(room && { room }) } : null
  }
  const mode: [RegExp, Command & { do: 'mode' }][] = [[/ (vue )?(plan|2d|top view) /, { do: 'mode', mode: 'plan' }], [/ (3d|design|conception|edition|edit) /, { do: 'mode', mode: 'design' }],
    [/ (visite|tour|walk|balade|first person) /, { do: 'mode', mode: 'tour' }], [/ (capture|scan|scanner) /, { do: 'mode', mode: 'capture' }]]
  const found = findItem(text, ctx, width)
  if (!found) return mode.find(([re]) => re.test(text))?.[1] ?? null
  const [item, said] = found
  // asked for, not just named: with a verb, or the piece first ("2 chaises…"); "brighten things up
  // near the bed" goes to the local model instead
  const lead = new RegExp(`^ ((\\d+|${Object.keys(NUMBERS).join('|')}|le|la|les|l|de|des|du|the|some|my|mon|ma|mes) )*${said.trim()} `)
  if (!lead.test(text) && !verb(/ (ajoute|rajoute|add|mets?|place|pose|put|installe?|veux|voudrai|want|need|besoin|faut|like) /)) return null
  // how many: a number word, not one that is part of the piece's name ("canapé 3 places")
  const n = / (\d+|un|une|a|an|one|deu|two|troi|three|quatre|four|cinq|five|six|huit|eight) /.exec(text.replace(said, ' '))?.[1]
  const qty = n ? (NUMBERS[n] ?? Math.min(+n, 12)) : 1
  const face = verb(/ (face|facing|vers|toward|devant|regardant|looking) /)
    ? verb(/ (fenetre|window|baie) /) ? 'window' as const : verb(/ (porte|door|entree|entrance) /) ? 'door' as const : undefined : undefined
  return { do: 'add', item, ...(qty > 1 && { qty }), ...(room && { room }), ...(width && { width }), ...(face && { face }) }
}

/** The JSON schema a local model answers in (Ollama structured outputs), limited to this project. */
export function schema(ctx: Context) {
  const ids = [...CATALOG_LIST.map((e) => e.id), ...(ctx.models ?? []).map((m) => `model:${m.id}`)]
  return {
    type: 'object', required: ['do'],
    properties: {
      do: { enum: ['add', 'remove', 'furnish', 'style', 'go', 'mode', 'export', 'undo', 'redo'] },
      item: { enum: ids }, qty: { type: 'integer', minimum: 1, maximum: 12 }, width: { type: 'number', minimum: 0.2, maximum: 6 },
      room: { enum: ctx.rooms.map((r) => r.id) }, face: { enum: ['window', 'door'] },
      style: { enum: ROOM_STYLES.map((s) => s.id) }, mode: { enum: MODES }, format: { enum: FORMATS },
    },
  }
}

/** A model's answer, kept only if it is a command this project can run. */
export function check(c: unknown, ctx: Context): Command | null {
  if (!c || typeof c !== 'object') return null
  const o = c as Record<string, unknown>
  const item = typeof o.item === 'string' && CATALOG[o.item] ? o.item : undefined
  const room = typeof o.room === 'string' && ctx.rooms.some((r) => r.id === o.room) ? o.room : undefined
  const opt = { ...(room && { room }) }
  switch (o.do) {
    case 'add': return item ? { do: 'add', item, ...opt, ...(Number.isInteger(o.qty) && (o.qty as number) > 1 && { qty: Math.min(o.qty as number, 12) }),
      ...(typeof o.width === 'number' && o.width > 0.2 && o.width < 6 && { width: o.width }), ...((o.face === 'window' || o.face === 'door') && { face: o.face }) } : null
    case 'remove': return item ? { do: 'remove', item, ...opt } : null
    case 'furnish': return { do: 'furnish', ...opt }
    case 'style': return ROOM_STYLES.some((s) => s.id === o.style) ? { do: 'style', style: o.style as string, ...opt } : null
    case 'go': return room ? { do: 'go', room } : null
    case 'mode': return MODES.includes(o.mode as never) ? { do: 'mode', mode: o.mode as (typeof MODES)[number] } : null
    case 'export': return FORMATS.includes(o.format as never) ? { do: 'export', format: o.format as (typeof FORMATS)[number] } : null
    case 'undo': case 'redo': return { do: o.do }
    default: return null
  }
}
