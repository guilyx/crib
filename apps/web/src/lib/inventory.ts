// The furniture list: what is in the project, room by room, as a shopping list with quantities.
import { CATALOG } from './catalog'
import { pointInPoly } from './geometry'
import { t } from './i18n'
import type { Design, HousePlan } from './types'

export interface InventoryRow {
  level: string
  room: string
  item: string
  qty: number
  width: number
  depth: number
  height: number
  color: string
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
    }
    const key = [li, row.room, row.item, row.width, row.depth, row.height, row.color].join('|')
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
  const head = [t('Niveau'), t('Pièce'), t('Meuble'), t('Quantité'), t('Largeur (m)'), t('Profondeur (m)'), t('Hauteur (m)'), t('Couleur')]
  const cell = (v: string | number) => {
    const s = String(v)
    return /[",;\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
  }
  const lines = [head, ...rows.map((r) => [r.level, r.room, r.item, r.qty, r.width, r.depth, r.height, r.color])]
  return '﻿' + lines.map((l) => l.map(cell).join(',')).join('\r\n') + '\r\n'
}
