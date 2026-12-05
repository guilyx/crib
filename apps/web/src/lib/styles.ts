// One-click looks for a room or a whole level: a floor and a wall colour that go together.
import { tk } from './i18n'
import type { FloorMaterialId, RoomOverride, RoomType } from './types'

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
