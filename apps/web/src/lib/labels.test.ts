import { afterEach, describe, expect, it, vi } from 'vitest'
import { cropBox, readLabels, tidy, toPixels } from './labels'
import type { Room, Vec2 } from './types'

const t = { x: 2, y: 1, scale: 0.01, rotation: 30, opacity: 1 }
// how the plan view lays a drawing pixel down in plan metres (PlanView: translate, rotate, scale)
const toPlan = ([u, v]: Vec2): Vec2 => {
  const a = (t.rotation * Math.PI) / 180
  return [t.x + t.scale * (u * Math.cos(a) - v * Math.sin(a)), t.y + t.scale * (u * Math.sin(a) + v * Math.cos(a))]
}
const room = (id: string, polygon: Vec2[], type: Room['type'] = 'living'): Room => ({ id, name: id, type, polygon, floor: 'parquet', wallColor: '#fff', ceiling: true })

describe('reading room names off a drawing', () => {
  it('finds a room’s pixels on the drawing, whatever its scale and turn', () => {
    const [u, v] = toPixels(toPlan([300, 120]), t)
    expect(u).toBeCloseTo(300, 6)
    expect(v).toBeCloseTo(120, 6)
    const box = cropBox(room('r', [toPlan([100, 100]), toPlan([500, 100]), toPlan([500, 300]), toPlan([100, 300])]), t, 2000, 2000)!
    expect(box.map(Math.round)).toEqual([68, 68, 464, 264]) // 400 × 200 px, and 8 % of 400 around it
    expect(cropBox(room('r', [toPlan([0, 0]), toPlan([4, 0]), toPlan([4, 4])]), t, 2000, 2000)).toBeNull() // a sliver
  })

  it('keeps the name, not the area', () => {
    expect(tidy('séjour 32,5 m²')).toBe('Séjour')
    expect(tidy('"CH. 2" 11 m2')).toBe('CH. 2')
  })

  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals() })
  it('asks the vision model about each room and types the rooms from what it reads', async () => {
    const canvas = { width: 0, height: 0, getContext: () => ({ fillRect() {}, drawImage() {}, fillStyle: '' }), toDataURL: () => 'data:image/png;base64,QUJD' }
    vi.spyOn(document, 'createElement').mockReturnValue(canvas as unknown as HTMLCanvasElement)
    const answers = ['Cuisine 9 m²', '', 'Ch. parents']
    const sent: string[][] = []
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => new Response(JSON.stringify(
      url.endsWith('/api/tags') ? { models: [{ name: 'qwen2.5vl' }] }
        : url.endsWith('/api/show') ? { capabilities: ['vision'] }
          : (sent.push(JSON.parse(String(init?.body)).messages[0].images), { message: { content: JSON.stringify({ label: answers[sent.length - 1] }) } }),
    ))))
    const sq = (x: number): Vec2[] => [toPlan([x, 0]), toPlan([x + 300, 0]), toPlan([x + 300, 300]), toPlan([x, 300])]
    const progress: number[] = []
    const got = await readLabels({ width: 2000, height: 2000 } as unknown as HTMLImageElement, t,
      [room('a', sq(0)), room('b', sq(400)), room('c', sq(800))], (d) => progress.push(d))
    expect(got).toEqual({ a: { name: 'Cuisine', type: 'kitchen' }, c: { name: 'Ch. parents', type: 'bedroom' } })
    expect(sent).toEqual([['QUJD'], ['QUJD'], ['QUJD']])
    expect(progress).toEqual([0, 1, 2, 3])
  })
})
