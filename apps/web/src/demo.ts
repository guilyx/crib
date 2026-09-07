// Scripted cinematic tour used by `?demo` (auto-plays in the browser) and by the promo recorder,
// which drives time explicitly through window.__cribDemo(t).
import * as THREE from 'three'
import { useStore, type Mode } from './store/useStore'

type V3 = [number, number, number]
export interface Segment {
  start: number
  end: number
  pos: V3[]                 // camera path (catmull-rom)
  look: V3[] | 'tangent'    // look-at path, or along the path
  caption: string
  sub?: string
  state: { mode: Mode; level?: string; showRoof?: boolean; xray?: boolean; showModel?: boolean; showSplats?: boolean }
  ease?: boolean
}

const C: V3 = [6.5, 3.2, 4.75] // house centre
export const SEGMENTS: Segment[] = [
  { start: 0, end: 6, pos: [[19, 6, 20], [11, 5, 22], [1, 5.5, 19], [-7, 6, 10]], look: [C, C, C, [6.5, 3.5, 4]],
    caption: 'CRIB', sub: 'Your house, as a digital twin', state: { mode: 'tour' } },
  { start: 6, end: 17, pos: [[4.67, 4.3, 15.5], [4.67, 4.27, 11.5], [4.67, 4.27, 8.6], [4.6, 4.27, 6.2], [4.6, 4.27, 4.6], [6.0, 4.27, 3.9], [7.9, 4.27, 3.9], [9.3, 4.27, 4.2], [10.0, 4.27, 5.6], [10.2, 4.27, 6.9]],
    look: 'tangent', caption: 'Walk through it', sub: 'Laptop, or phone with a joystick', state: { mode: 'tour' } },
  { start: 17, end: 24, pos: [[17, 12, 15], [7, 11, 18], [-5, 10, 12]], look: [[6.5, 2.5, 4.75], [6.5, 2.5, 4.75], [6.5, 2.5, 4.75]],
    caption: 'Furnish · repaint · re-floor', sub: 'Every room, every level', state: { mode: 'design', level: 'etg' }, ease: true },
  { start: 24, end: 28, pos: [[-5, 10, 12], [0, 11, 15], [7, 10, 16]], look: [[6.5, 0.5, 4.75], [6.5, 0.5, 4.75], [6.5, 0.5, 4.75]],
    caption: 'Ground floor, garage, cellar', sub: 'Dollhouse cut-away', state: { mode: 'design', level: 'rdc' }, ease: true },
  { start: 28, end: 32, pos: [[0, 0, 0]], look: [[0, 0, 0]],
    caption: 'Built from the architect’s plans', sub: 'To the centimetre', state: { mode: 'plan', level: 'etg' } },
  // real Gaussian splats reconstructed from the owner's photos (plan model hidden)
  { start: 32, end: 38, pos: [[9.9, 4.15, 6.9], [10.3, 4.15, 6.6], [10.9, 4.15, 6.4]], look: [[11.9, 3.9, 4.6], [12.2, 3.9, 4.9], [12.6, 3.9, 5.4]],
    caption: 'Your photos in → Gaussian splats out', sub: 'Living room, reconstructed from 10 phone photos', state: { mode: 'tour', level: 'etg', showModel: false, showSplats: true } },
  { start: 38, end: 43, pos: [[8.8, 4.2, 1.1], [9.1, 4.2, 1.2], [9.5, 4.2, 1.35]], look: [[12.6, 3.9, 1.2], [12.6, 3.9, 1.4], [12.6, 3.95, 1.8]],
    caption: 'Every room becomes a photoreal twin', sub: 'Reconstructed locally on your GPU — nothing leaves the house', state: { mode: 'tour', level: 'etg', showModel: false, showSplats: true } },
  { start: 43, end: 47, pos: [[7.0, 4.27, 8.6], [6.4, 4.27, 8.2], [5.9, 4.27, 7.7]], look: [[7.0, 3.5, 6.4], [7.2, 3.6, 6.2], [7.6, 3.6, 6.0]],
    caption: 'Try ideas before you buy', sub: '50+ parametric pieces, measuring tape, undo', state: { mode: 'tour', level: 'etg', showSplats: false } },
  { start: 47, end: 52, pos: [[16, 7, -14], [6.5, 8, -16], [-6, 7, -12]], look: [C, C, C],
    caption: 'CRIB', sub: 'github.com/guilyx/crib', state: { mode: 'tour' } },
]
export const DEMO_LENGTH = SEGMENTS[SEGMENTS.length - 1].end

export const demoClock = { t: 0, manual: false, playing: true }

const curves = new Map<Segment, { pos: THREE.CatmullRomCurve3; look?: THREE.CatmullRomCurve3 }>()
function curveFor(seg: Segment) {
  let c = curves.get(seg)
  if (!c) {
    const v = (p: V3) => new THREE.Vector3(...p)
    const pos = new THREE.CatmullRomCurve3(seg.pos.length > 1 ? seg.pos.map(v) : [v(seg.pos[0]), v(seg.pos[0])], false, 'centripetal')
    const look = seg.look === 'tangent' ? undefined : new THREE.CatmullRomCurve3(seg.look.length > 1 ? seg.look.map(v) : [v(seg.look[0]), v(seg.look[0])], false, 'centripetal')
    c = { pos, look }
    curves.set(seg, c)
  }
  return c
}

export function segmentAt(t: number) {
  const tt = ((t % DEMO_LENGTH) + DEMO_LENGTH) % DEMO_LENGTH
  const seg = SEGMENTS.find((s) => tt >= s.start && tt < s.end) ?? SEGMENTS[0]
  return { seg, u: (tt - seg.start) / (seg.end - seg.start) }
}

const smooth = (u: number) => u * u * (3 - 2 * u)

/** Camera pose at time t. */
export function poseAt(t: number, out: { pos: THREE.Vector3; look: THREE.Vector3 }) {
  const { seg, u } = segmentAt(t)
  const c = curveFor(seg)
  const uu = seg.ease ? smooth(u) : u
  c.pos.getPoint(Math.min(0.999, uu), out.pos)
  if (c.look) c.look.getPoint(Math.min(0.999, uu), out.look)
  else {
    const tan = c.pos.getTangent(Math.min(0.999, uu)).normalize()
    // look slightly ahead and gently down, like a walker
    out.look.copy(out.pos).addScaledVector(tan, 3).add(new THREE.Vector3(0, -0.25, 0))
  }
  return seg
}

let lastKey = ''
/** Push the segment's UI state into the store (idempotent). */
export function applyDemoState(t: number) {
  const { seg } = segmentAt(t)
  const key = `${seg.start}`
  if (key === lastKey) return
  lastKey = key
  const s = useStore.getState()
  const patch: Partial<ReturnType<typeof useStore.getState>> = {
    mode: seg.state.mode, panelOpen: false, selectedId: null, placing: null,
    showRoof: seg.state.showRoof ?? true, xray: seg.state.xray ?? false,
    showModel: seg.state.showModel ?? true, showExterior: seg.state.showModel ?? true, showSplats: seg.state.showSplats ?? false,
  }
  if (seg.state.level) patch.levelId = seg.state.level
  s.set(patch)
}

export function installDemoApi() {
  const w = window as unknown as { __cribDemo?: (t: number) => Promise<void>; __cribDemoLength?: number }
  w.__cribDemoLength = DEMO_LENGTH
  w.__cribDemo = (t: number) => {
    demoClock.manual = true
    demoClock.t = t
    applyDemoState(t)
    return new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())))
  }
}
