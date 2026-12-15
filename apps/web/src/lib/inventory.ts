// The furniture list: what is in the project, room by room, as a shopping list with quantities.
import { CATALOG } from './catalog'
import { pointInPoly } from './geometry'
import { t } from './i18n'
import type { Design, HousePlan } from './types'
import { priceOf } from './prices'

export interface InventoryRow {
  level: string
  room: string
  item: string
  qty: number
  width: number
  depth: number
  height: number
  color: string
  /** each, in euros: the piece's own price, else the catalogue estimate */
  price: number
  link: string
}

const cm = (m: number) => Math.round(m * 100) / 100

/** One row per kind of piece per room; identical pieces (same name, size and colour) add up. */
export function inventory(plan: HousePlan, design: Design): InventoryRow[] {
  const rows = new Map<string, { order: number; row: InventoryRow }>()
  for (const it of design.items) {
    const e = CATALOG[it.catalog]
    if (!e) continue
    const li = Math.max(0, plan.levels.findIndex((l) => l.id === it.level))
    const level = plan.levels[li]
    if (!level) continue
    const room = level.rooms.find((r) => pointInPoly([it.position[0], it.position[2]], r.polygon))
    const row: InventoryRow = {
      level: level.name,
      room: room ? (design.rooms[room.id]?.name ?? room.name) : '',
      item: it.name ?? t(e.name),
      qty: 1,
      width: cm(e.size[0] * it.scale[0]),
      depth: cm(e.size[2] * it.scale[2]),
      height: cm(e.size[1] * it.scale[1]),
      color: (it.color ?? e.color).toLowerCase(),
      price: priceOf(it),
      link: it.link ?? '',
    }
    const key = [li, row.room, row.item, row.width, row.depth, row.height, row.color, row.price, row.link].join('|')
    const seen = rows.get(key)
    if (seen) seen.row.qty++
    else rows.set(key, { order: li, row })
  }
  return [...rows.values()]
    .sort((a, b) => a.order - b.order || a.row.room.localeCompare(b.row.room) || a.row.item.localeCompare(b.row.item))
    .map((r) => r.row)
}

/** CSV that Excel, Numbers and LibreOffice open as-is (UTF-8 mark, CRLF, quoted where needed). */
export function inventoryCSV(rows: InventoryRow[]): string {
  const head = [t('Niveau'), t('Pièce'), t('Meuble'), t('Quantité'), t('Largeur (m)'), t('Profondeur (m)'), t('Hauteur (m)'), t('Couleur'), t('Prix unitaire (€)'), t('Total (€)'), t('Lien'), t('Boutique')]
  const cell = (v: string | number) => {
    const s = String(v)
    return /[",;\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
  }
  const lines = [head, ...rows.map((r) => [r.level, r.room, r.item, r.qty, r.width, r.depth, r.height, r.color, r.price, r.price * r.qty, r.link, shopOf(r.link)])]
  lines.push(['', '', t('Total'), rows.reduce((a, r) => a + r.qty, 0), '', '', '', '', '', budget(rows).total, '', ''])
  return '﻿' + lines.map((l) => l.map(cell).join(',')).join('\r\n') + '\r\n'
}

/** The shop a link points to: its host without the www. '' when there is no usable link. */
export function shopOf(link: string): string {
  try { return /^https?:\/\//i.test(link) ? new URL(link).hostname.replace(/^www\./, '') : '' } catch { return '' }
}

/** The shopping list by shop: what to buy where, and what it comes to. Pieces without a link last. */
export function shops(rows: InventoryRow[]) {
  const by = new Map<string, { total: number; rows: InventoryRow[] }>()
  for (const r of rows) {
    const k = shopOf(r.link), s = by.get(k) ?? { total: 0, rows: [] }
    s.total += r.price * r.qty
    s.rows.push(r)
    by.set(k, s)
  }
  return [...by].map(([shop, v]) => ({ shop, ...v })).sort((a, b) => +!a.shop - +!b.shop || b.total - a.total)
}

/** What the furniture adds up to, in all and room by room. */
export function budget(rows: InventoryRow[]) {
  const rooms = new Map<string, number>()
  let total = 0
  for (const r of rows) {
    const k = r.room || t('Hors pièce')
    rooms.set(k, (rooms.get(k) ?? 0) + r.price * r.qty)
    total += r.price * r.qty
  }
  return { total, rooms: [...rooms].sort((a, b) => b[1] - a[1]), shops: shops(rows) }
}
