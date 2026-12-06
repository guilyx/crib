// Room names read off the drawing by a local vision model: each room's patch of the plan is shown to
// it on its own (small models read one label far better than a whole sheet), and what it reads
// becomes the room's name and, through typeFromLabel, its type.
import { askJSON } from './ai'
import { typeFromLabel } from './roomtype'
import type { HousePlan, Room, RoomType, Vec2 } from './types'

type Transform = NonNullable<HousePlan['drawings'][number]['transform']>

/** Plan metres → drawing pixels: the inverse of how the plan view lays the drawing down
 *  (translate, then rotate in degrees, then scale). */
export function toPixels([x, y]: Vec2, t: Transform): Vec2 {
  const a = (t.rotation * Math.PI) / 180, vx = (x - t.x) / t.scale, vy = (y - t.y) / t.scale
  return [vx * Math.cos(a) + vy * Math.sin(a), -vx * Math.sin(a) + vy * Math.cos(a)]
}

/** The pixel box of a room on the drawing, a little wider so a label on its edge is in. */
export function cropBox(room: Pick<Room, 'polygon'>, t: Transform, w: number, h: number): [number, number, number, number] | null {
  const px = room.polygon.map((p) => toPixels(p, t))
  const xs = px.map((p) => p[0]), ys = px.map((p) => p[1]), pad = 0.08 * Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys))
  const x0 = Math.max(0, Math.min(...xs) - pad), y0 = Math.max(0, Math.min(...ys) - pad)
  const x1 = Math.min(w, Math.max(...xs) + pad), y1 = Math.min(h, Math.max(...ys) + pad)
  return x1 - x0 > 8 && y1 - y0 > 8 ? [x0, y0, x1 - x0, y1 - y0] : null
}

const SCHEMA = { type: 'object', properties: { label: { type: 'string' } }, required: ['label'] }
const PROMPT = 'This is a crop of an architectural floor plan, centred on one room. What is the name of the room written inside it '
  + '(for example "Séjour", "Chambre 2", "SdB", "Kitchen", "Bed 1")? Answer with the name as written, without its area or '
  + 'dimensions, or an empty string if no name is written in the middle of the crop.'

/** A cleaned-up label: no area ("12,5 m²"), no stray punctuation, a capital first letter. */
export const tidy = (s: string) => {
  const c = s.replace(/\d+([.,]\d+)?\s*m(²|2)(?![a-z])/gi, '').replace(/[«»"“”:]+/g, ' ').replace(/\s+/g, ' ').trim()
  return c.charAt(0).toUpperCase() + c.slice(1)
}

/** Reads each room's label; rooms without a readable label are left out. */
export async function readLabels(image: CanvasImageSource & { width: number; height: number }, t: Transform, rooms: Room[],
  onProgress?: (done: number, total: number) => void): Promise<Record<string, { name: string; type: RoomType }>> {
  const out: Record<string, { name: string; type: RoomType }> = {}
  const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d')!
  for (const [k, room] of rooms.entries()) {
    onProgress?.(k, rooms.length)
    const box = cropBox(room, t, image.width, image.height)
    if (!box) continue
    const s = Math.min(1, 768 / Math.max(box[2], box[3]))
    canvas.width = Math.round(box[2] * s); canvas.height = Math.round(box[3] * s)
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(image, box[0], box[1], box[2], box[3], 0, 0, canvas.width, canvas.height)
    const { label } = await askJSON<{ label: string }>(PROMPT, SCHEMA, [canvas.toDataURL('image/png').split(',')[1]])
    const name = tidy(label ?? '')
    if (name && !/^(none|aucun|n\/?a)$/i.test(name)) out[room.id] = { name, type: typeFromLabel(name) ?? room.type }
  }
  onProgress?.(rooms.length, rooms.length)
  return out
}
