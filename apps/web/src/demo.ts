// Scripted cinematic tour used by `?demo` (auto-plays in the browser) and by the promo recorder,
// which drives time explicitly through window.__cribDemo(t).
//
// Splat shots are defined by *scene + source photo name*: the camera pose is resolved at runtime from
// the scene's cameras.json and its placement transform, so re-training / re-placing a splat never
// breaks the shot list. A few-view splat is only sharp near the photographed viewpoints, so those shots
// are slow pushes/pans around the original poses.
import * as THREE from 'three'
import { useStore, type Mode } from './store/useStore'
import type { SceneMeta } from './lib/types'

type V3 = [number, number, number]
export interface SplatView {
  scene: string
  camera: string
  push?: number
  pan?: number
  tilt?: number
  /** seconds of cross-fade from the source photo into the splat at the start of the shot */
  fade?: number
}
export interface Segment {
  start: number
  end: number
  pos?: V3[]
  look?: V3[] | 'tangent'
  view?: SplatView            // camera path derived from a splat's original photo pose
  photos?: string[]           // source photos to flash as an overlay
  caption: string
  sub?: string
  state: { mode: Mode; level?: string; showRoof?: boolean; xray?: boolean; showModel?: boolean; showSplats?: boolean }
  ease?: boolean
}

const C: V3 = [6.5, 3.2, 4.75] // house centre
const P = (...n: number[]) => n.map((x) => `photos/IMG_${x}.JPG`)
const SPLAT_ETG = { mode: 'tour' as Mode, level: 'etg', showModel: false, showSplats: true }
const SPLAT_RDC = { mode: 'tour' as Mode, level: 'rdc', showModel: false, showSplats: true }
export let SEGMENTS: Segment[] = [
  { start: 0, end: 5, pos: [[19, 6, 20], [11, 5, 22], [1, 5.5, 19]], look: [C, C, C],
    caption: 'CRIB', sub: 'Your house, as a photoreal digital twin', state: { mode: 'tour' } },
  { start: 5, end: 9, pos: [[10.9, 4.15, 6.4]], look: [[12.6, 3.9, 5.4]], photos: P(1507, 1508, 1509, 1510, 1520, 1521, 1522, 1523, 1524, 1465),
    caption: 'Phone photos of every room…', sub: 'no LiDAR, no scanner', state: { mode: 'tour', level: 'etg', showModel: false, showSplats: true } },
  // Each splat shot opens on the source photo, dissolves into the reconstruction from that exact pose,
  // then moves only ~15 cm. Measured on held-out views, this pipeline renders 30+ dB at a training pose
  // and ~11 dB far from one, so the film stays close to the poses and cuts instead of flying.
  { start: 9, end: 13.5, view: { scene: 'sejour', camera: 'IMG_1507.jpg', push: 0.18, pan: 0.03, fade: 1.5 },
    caption: 'Photo → 3D', sub: 'The image dissolves into the reconstruction', state: SPLAT_ETG },
  { start: 13.5, end: 17.5, view: { scene: 'sejour', camera: 'IMG_1510.jpg', push: 0.16, pan: -0.035, fade: 1.2 },
    caption: 'Real materials, real light', sub: 'Living room', state: SPLAT_ETG },
  { start: 17.5, end: 21.5, view: { scene: 'sejour', camera: 'IMG_1522.jpg', push: 0.16, pan: 0.03, fade: 1.2 },
    caption: 'It is 3D — look again', sub: 'Real parallax, not a panorama', state: SPLAT_ETG },
  { start: 21.5, end: 25.5, view: { scene: 'sejour', camera: 'IMG_1524.jpg', push: 0.15, pan: 0.03, tilt: 0.008, fade: 1.2 },
    caption: 'Ten photos, one room', state: SPLAT_ETG },
  { start: 25.5, end: 29.5, view: { scene: 'cuisine', camera: 'IMG_1511.jpg', push: 0.18, pan: 0.03, fade: 1.2 },
    caption: 'Kitchen', sub: 'Eight photos → one splat', state: SPLAT_ETG },
  { start: 29.5, end: 33.5, view: { scene: 'ch1', camera: 'IMG_1445.jpg', push: 0.16, pan: 0.03, fade: 1.2 },
    caption: 'Bedroom', sub: 'Room by room, the whole house', state: SPLAT_RDC },
  { start: 33.5, end: 37, view: { scene: 'ch1', camera: 'IMG_1443.jpg', push: 0.14, pan: -0.03, fade: 1.1 },
    caption: 'Bedroom', state: SPLAT_RDC },
  { start: 37, end: 42.5, pos: [[17, 12, 15], [7, 11, 18], [-5, 10, 12]], look: [[6.5, 2.5, 4.75], [6.5, 2.5, 4.75], [6.5, 2.5, 4.75]],
    caption: 'Splats sit inside the plan-accurate model', sub: 'Digitised from the architect’s drawings', state: { mode: 'design', level: 'etg', xray: true, showSplats: true }, ease: true },
  { start: 42.5, end: 47.5, pos: [[7.0, 4.27, 8.6], [6.4, 4.27, 8.2], [5.9, 4.27, 7.7]], look: [[7.0, 3.5, 6.4], [7.2, 3.6, 6.2], [7.6, 3.6, 6.0]],
    caption: 'Furnish, repaint, re-floor — try ideas before you buy', sub: '50+ parametric pieces, measuring tape, undo', state: { mode: 'tour', level: 'etg' } },
  { start: 47.5, end: 52.5, pos: [[16, 7, -14], [6.5, 8, -16], [-6, 7, -12]], look: [C, C, C],
    caption: 'CRIB', sub: 'github.com/guilyx/crib · local · open source', state: { mode: 'tour' } },
]
export let DEMO_LENGTH = SEGMENTS[SEGMENTS.length - 1].end

/** A project can ship its own shot list: `demo.json` (a Segment[]) next to its plan. */
async function loadShots(houseId: string) {
  const res = await fetch(`/data/houses/${houseId}/demo.json`).catch(() => null)
  if (!res?.ok || !res.headers.get('content-type')?.includes('json')) return
  const shots = (await res.json()) as Segment[]
  if (!Array.isArray(shots) || !shots.length) return
  SEGMENTS = shots
  DEMO_LENGTH = shots[shots.length - 1].end
  curves.clear()
  lastKey = ''
  applyDemoState(demoClock.t)
}

export const demoClock = { t: 0, manual: false, playing: true }

// ---- splat camera poses ---------------------------------------------------------------------
interface CamPose { pos: THREE.Vector3; fwd: THREE.Vector3; fovDeg: number; photo: string; aspect: number }
const poseCache = new Map<string, CamPose | null>()
const pending = new Map<string, Promise<void>>()

function quatToMatrix(q: [number, number, number, number]) {
  return new THREE.Matrix4().makeRotationFromQuaternion(new THREE.Quaternion(...q))
}

/** Resolve the world pose of `camera` (photo name) inside splat `sceneId`, using the scene's transform. */
async function resolvePose(sceneId: string, camera: string): Promise<CamPose | null> {
  const st = useStore.getState()
  const meta: SceneMeta | undefined = st.scenes.find((s) => s.id === sceneId)
  if (!meta || !st.houseId) return null
  const res = await fetch(`/data/houses/${st.houseId}/scenes/${sceneId}/colmap/cameras.json`)
  if (!res.ok) return null
  const cams = (await res.json()).cameras as { name: string; c2w: number[][]; w: number; h: number; fx: number; fy: number }[]
  const cam = cams.find((c) => c.name === camera) ?? cams[0]
  if (!cam || !meta.upright) return null
  const tf = st.design.scenes[sceneId] ?? meta.transform ?? { position: [0, 0, 0], rotation: [0, 0, 0], scale: 1 }
  const M = new THREE.Matrix4().compose(new THREE.Vector3(...tf.position), new THREE.Quaternion().setFromEuler(new THREE.Euler(...tf.rotation)), new THREE.Vector3(tf.scale, tf.scale, tf.scale))
    .multiply(quatToMatrix(meta.upright.quaternion))
    .multiply(new THREE.Matrix4().makeTranslation(-meta.upright.center[0], -meta.upright.center[1], -meta.upright.center[2]))
  const c2w = cam.c2w
  const pos = new THREE.Vector3(c2w[0][3], c2w[1][3], c2w[2][3]).applyMatrix4(M)
  const fwd = new THREE.Vector3(c2w[0][2], c2w[1][2], c2w[2][2]).transformDirection(M).normalize() // camera +z = viewing direction
  // match the photo's vertical field of view so the overlay and the render coincide
  const fovDeg = 2 * Math.atan(cam.h / 2 / cam.fy) * (180 / Math.PI)
  return { pos, fwd, fovDeg, photo: `/data/houses/${st.houseId}/scenes/${sceneId}/images/${cam.name}`, aspect: cam.w / cam.h }
}

export function preloadPoses() {
  for (const seg of SEGMENTS) {
    if (!seg.view) continue
    const key = `${seg.view.scene}/${seg.view.camera}`
    if (!poseCache.has(key) && !pending.has(key)) {
      pending.set(key, resolvePose(seg.view.scene, seg.view.camera).then((p) => { poseCache.set(key, p) }).catch(() => { poseCache.set(key, null) }))
    }
  }
  return Promise.all(pending.values())
}

const curves = new Map<Segment, { pos: THREE.CatmullRomCurve3; look?: THREE.CatmullRomCurve3 }>()
function curveFor(seg: Segment) {
  let c = curves.get(seg)
  if (!c) {
    const v = (p: V3) => new THREE.Vector3(...p)
    const ppts = seg.pos ?? [[0, 0, 0]]
    const pos = new THREE.CatmullRomCurve3(ppts.length > 1 ? ppts.map(v) : [v(ppts[0]), v(ppts[0])], false, 'centripetal')
    const look = !seg.look || seg.look === 'tangent' ? undefined : new THREE.CatmullRomCurve3(seg.look.length > 1 ? seg.look.map(v) : [v(seg.look[0]), v(seg.look[0])], false, 'centripetal')
    c = { pos, look }
    curves.set(seg, c)
  }
  return c
}

export function viewPose(seg: Segment): CamPose | null | undefined {
  return seg.view ? poseCache.get(`${seg.view.scene}/${seg.view.camera}`) : undefined
}

export function segmentAt(t: number) {
  const tt = ((t % DEMO_LENGTH) + DEMO_LENGTH) % DEMO_LENGTH
  const seg = SEGMENTS.find((s) => tt >= s.start && tt < s.end) ?? SEGMENTS[0]
  return { seg, u: (tt - seg.start) / (seg.end - seg.start) }
}

const smooth = (u: number) => u * u * (3 - 2 * u)
const UP = new THREE.Vector3(0, 1, 0)

/** Camera pose at time t; `out.fov` is set when the shot must match a photo's optics. */
export function poseAt(t: number, out: { pos: THREE.Vector3; look: THREE.Vector3; fov?: number }) {
  const { seg, u } = segmentAt(t)
  const uu = seg.ease ? smooth(u) : u
  out.fov = undefined
  if (seg.view) {
    const cp = poseCache.get(`${seg.view.scene}/${seg.view.camera}`)
    if (cp) {
      // hold exactly on the photo's pose while it cross-fades, then push in slowly
      const dur = seg.end - seg.start
      const hold = Math.min(0.9, (seg.view.fade ?? 0) / dur)
      const m = hold >= 1 ? 0 : Math.max(0, (uu - hold) / (1 - hold))
      const fwd = cp.fwd.clone()
      const right = new THREE.Vector3().crossVectors(fwd, UP).normalize()
      const dir = fwd.clone().applyAxisAngle(UP, -(seg.view.pan ?? 0) * m).normalize()
      dir.y += (seg.view.tilt ?? 0) * m
      out.pos.copy(cp.pos).addScaledVector(fwd, (seg.view.push ?? 0.3) * m).addScaledVector(right, 0.06 * Math.sin(m * Math.PI))
      out.look.copy(out.pos).addScaledVector(dir, 3)
      out.fov = cp.fovDeg
      return seg
    }
    // pose not resolved yet: fall back to the room's centre at eye height
    out.pos.set(10.5, 4.15, 6.5); out.look.set(12, 3.9, 5)
    return seg
  }
  const c = curveFor(seg)
  c.pos.getPoint(Math.min(0.999, uu), out.pos)
  if (c.look) c.look.getPoint(Math.min(0.999, uu), out.look)
  else {
    const tan = c.pos.getTangent(Math.min(0.999, uu)).normalize()
    out.look.copy(out.pos).addScaledVector(tan, 3).add(new THREE.Vector3(0, -0.25, 0))
  }
  return seg
}

/** Opacity of the source-photo overlay at time t (1 = photo, 0 = pure splat). */
export function photoFadeAt(t: number): { src: string; opacity: number; aspect: number } | null {
  const { seg, u } = segmentAt(t)
  if (!seg.view?.fade) return null
  const cp = poseCache.get(`${seg.view.scene}/${seg.view.camera}`)
  if (!cp) return null
  const dur = seg.end - seg.start
  const f = seg.view.fade / dur
  const opacity = u >= f ? 0 : 1 - smooth(Math.min(1, u / Math.max(f, 1e-3)))
  return { src: cp.photo, opacity, aspect: cp.aspect }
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
  const w = window as unknown as { __cribDemo?: (t: number) => Promise<void>; __cribDemoLength?: number; __cribDemoReady?: () => Promise<void> }
  // the shot list depends on the project, which is only known once the store has opened one
  const shots = new Promise<void>((done) => {
    const go = () => { const id = useStore.getState().houseId; if (id) void loadShots(id).then(() => { w.__cribDemoLength = DEMO_LENGTH; done() }); return !!id }
    if (!go()) { const stop = useStore.subscribe(() => { if (go()) stop() }) }
  })
  w.__cribDemoLength = DEMO_LENGTH
  w.__cribDemoReady = () => shots.then(preloadPoses).then(() => undefined)
  w.__cribDemo = (t: number) => {
    demoClock.manual = true
    demoClock.t = t
    applyDemoState(t)
    return new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())))
  }
}
