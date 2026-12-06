// One-click looks for a room or a whole level: a floor and a wall colour that go together.
import { t, tk } from './i18n'
import { polyArea } from './geometry'
import type { FloorMaterialId, Room, RoomOverride, RoomType } from './types'

/** Room types by name, in the order the type picker lists them. */
export const ROOM_LABELS: Record<RoomType, string> = {
  living: tk('Séjour'), bedroom: tk('Chambre'), kitchen: tk('Cuisine'), bathroom: tk('Salle de bain'), wc: tk('WC'), corridor: tk('Couloir'),
  stairs: tk('Escalier'), storage: tk('Rangement'), laundry: tk('Buanderie'), garage: tk('Garage'), outdoor: tk('Extérieur'),
}

/** Rooms named after their type in the interface's language; several of a kind are numbered
 *  biggest first, so "Chambre 1" is the main bedroom. */
export function nameRooms<R extends Pick<Room, 'type' | 'polygon' | 'name'>>(rooms: R[]): R[] {
  const byType = new Map<RoomType, R[]>()
  for (const r of rooms) byType.set(r.type, [...(byType.get(r.type) ?? []), r])
  return rooms.map((r) => {
    const same = byType.get(r.type)!
    const base = t(ROOM_LABELS[r.type])
    return { ...r, name: same.length > 1 ? `${base} ${[...same].sort((a, b) => polyArea(b.polygon) - polyArea(a.polygon)).indexOf(r) + 1}` : base }
  })
}

/** Floor finishes by name (the textures themselves are drawn in materials.ts, with the 3D view). */
export const FLOOR_LABELS: Record<FloorMaterialId, string> = {
  parquet: tk('Parquet chêne'), laminate: tk('Stratifié clair'), tile: tk('Carrelage gris'), tile_dark: tk('Carrelage noir'),
  tile_pattern: tk('Carrelage rétro'), concrete: tk('Béton'), carpet: tk('Moquette'), stone: tk('Pierre'),
}

export interface RoomStyle {
  id: string
  name: string
  floor: FloorMaterialId
  /** bathrooms, WCs, laundries and kitchens get a floor that takes water */
  wet: FloorMaterialId
  wall: string
}

export const ROOM_STYLES: RoomStyle[] = [
  { id: 'nordic', name: tk('Nordique'), floor: 'laminate', wet: 'tile', wall: '#f4f1ea' },
  { id: 'warm', name: tk('Chaleureux'), floor: 'parquet', wet: 'tile_pattern', wall: '#efe2cf' },
  { id: 'sage', name: tk('Sauge'), floor: 'parquet', wet: 'tile', wall: '#cdd8c4' },
  { id: 'coast', name: tk('Bord de mer'), floor: 'laminate', wet: 'tile', wall: '#dce8ee' },
  { id: 'loft', name: tk('Loft'), floor: 'concrete', wet: 'tile_dark', wall: '#c9cbcd' },
  { id: 'mineral', name: tk('Minéral'), floor: 'stone', wet: 'stone', wall: '#e6e0d6' },
]

/** What each floor looks like in a swatch (the textures themselves are drawn on canvases). */
export const FLOOR_SWATCH: Record<FloorMaterialId, string> = {
  parquet: '#a8794f', laminate: '#d8c3a0', tile: '#b9bcbf', tile_dark: '#3d3f43',
  tile_pattern: '#c58f6a', concrete: '#9c9a96', carpet: '#8c8f99', stone: '#cfc6b8',
}

const WET: ReadonlySet<RoomType> = new Set(['bathroom', 'wc', 'laundry', 'kitchen'])

/** The override a style gives a room of this type; null for rooms a style should not touch. */
export function styleFor(style: RoomStyle, type: RoomType): RoomOverride | null {
  if (type === 'garage' || type === 'outdoor') return null
  return { floor: WET.has(type) ? style.wet : style.floor, wallColor: style.wall }
}
