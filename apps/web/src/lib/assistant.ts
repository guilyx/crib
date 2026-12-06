// The assistant's hands: a command (from the grammar, or a local model's reading) carried out with
// the app's own actions, so it is undone, saved and shared like any edit. Says what it did.
import { askJSON } from './ai'
import { CATALOG } from './catalog'
import { check, parse, schema, type Command, type Context } from './command'
import { pointInPoly } from './geometry'
import { t } from './i18n'
import { ROOM_STYLES, styleFor } from './styles'
import { centroid, useStore } from '../store/useStore'

export function context(): Context {
  const { plan, levelId, design } = useStore.getState()
  const level = plan?.levels.find((l) => l.id === levelId)
  return {
    rooms: (level?.rooms ?? []).map((r) => ({ id: r.id, name: r.name, type: r.type })),
    models: Object.entries(design.models ?? {}).map(([id, m]) => ({ id, name: m.name })),
  }
}

/** A sentence read by the grammar, else by the local model if there is one; null if neither can. */
export async function understand(sentence: string, ctx = context()): Promise<Command | null> {
  const c = parse(sentence, ctx)
  if (c) return c
  const rooms = ctx.rooms.map((r) => `${r.id}: ${r.name} (${r.type})`).join('; ')
  const prompt = `You turn a request about a home design app into one command. Rooms: ${rooms}. `
    + `Pieces are catalogue ids such as sofa_3, bed_double, dining_table, desk, wardrobe_2, rug, plant. `
    + `width is in metres. Request: ${sentence}`
  try { return check(await askJSON(prompt, schema(ctx)), ctx) } catch { return null }
}

const nameOf = (id: string) => t(CATALOG[id]?.name ?? id)

/** Carries a command out; the sentence to show back. */
export async function run(c: Command): Promise<string> {
  const st = useStore.getState()
  const room = 'room' in c && c.room ? st.plan?.levels.find((l) => l.id === st.levelId)?.rooms.find((r) => r.id === c.room) : undefined
  switch (c.do) {
    case 'add': {
      if (st.mode !== 'design' && st.mode !== 'plan') st.setMode('design')
      const n = await st.place(c.item, { roomId: c.room, qty: c.qty, width: c.width, face: c.face })
      return n ? t('{n} × {item} posé(s){where}.', { n, item: nameOf(c.item), where: room ? ` · ${room.name}` : '' })
        : t('Pas de place pour {item}{where}.', { item: nameOf(c.item), where: room ? ` · ${room.name}` : '' })
    }
    case 'remove': {
      const level = st.plan?.levels.find((l) => l.id === st.levelId)
      const inRoom = (p: [number, number, number]) => !room || (level && pointInPoly([p[0], p[2]], room.polygon))
      const ids = st.design.items.filter((i) => i.level === st.levelId && i.catalog === c.item && inRoom(i.position)).map((i) => i.id)
      if (ids.length) st.removeItems(ids)
      return ids.length ? t('{n} × {item} retiré(s).', { n: ids.length, item: nameOf(c.item) }) : t('Aucun {item} ici.', { item: nameOf(c.item) })
    }
    case 'furnish': {
      const r = await st.furnish(c.room)
      return r.added ? t('{n} meubles posés.', { n: r.added }) : t('Rien à meubler : les pièces sont déjà meublées.')
    }
    case 'style': {
      const style = ROOM_STYLES.find((s) => s.id === c.style)!, level = st.plan?.levels.find((l) => l.id === st.levelId)
      const rooms = room ? [room] : level?.rooms ?? []
      st.setRooms(Object.fromEntries(rooms.flatMap((r) => { const o = styleFor(style, r.type); return o ? [[r.id, o]] : [] })))
      return t('Style {style} appliqué.', { style: t(style.name) })
    }
    case 'go': {
      const level = st.plan?.levels.find((l) => l.id === st.levelId)
      if (!room || !level) return t('Pièce introuvable.')
      const [x, z] = centroid(room.polygon)
      st.setMode('tour')
      st.teleport(level.id, [x, level.elevation + 1.62, z], Math.PI)
      return room.name
    }
    case 'mode': st.setMode(c.mode); return ''
    case 'undo': st.undo(); return ''
    case 'redo': st.redo(); return ''
    case 'export': {
      const ex = await import('./exporters'), { plan, design, levelId } = st, name = plan?.name ?? 'crib'
      if (!plan) return ''
      if (['glb', 'usdz', 'png'].includes(c.format) && st.mode === 'plan') st.setMode('design')
      switch (c.format) {
        case 'pdf': ex.printSheet(plan, design); break
        case 'svg': ex.exportPlanSVG(name, plan, design, levelId); break
        case 'dxf': ex.exportDXF(name, plan, design); break
        case 'ifc': ex.exportIFC(name, plan, design); break
        case 'glb': await ex.exportGLB(name); break
        case 'usdz': await ex.exportUSDZ(name); break
        case 'png': await ex.exportViewPNG(name); break
      }
      return t('Export {format} lancé.', { format: c.format.toUpperCase() })
    }
  }
}
