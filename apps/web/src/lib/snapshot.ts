// What an agent asks an open tab for (over the live channel, from the MCP server): the things only a
// browser makes. A picture of the plan or of the 3D view, a photoreal render, the model as .glb or
// .usdz. Loaded the first time something asks.
import { sceneRef, useStore } from '../store/useStore'
import { toSVG } from './cad'
import { modelBytes } from './exporters'
import type { LiveMessage } from './live'

type Ask = Extract<LiveMessage, { type: 'ask' }>
type Answer = Extract<LiveMessage, { type: 'answer' }>

const PART = 1_500_000 // characters per message: the relay drops anything over 2 MB
const SIDE = 1600 // pixels on the long side: what vision models read, and well under their limits
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
const me = Math.random().toString(36).slice(2, 10) // which tab: parts from two tabs must not mix

/** Answers one request; `taken` says whether another tab already has. */
export async function answer(q: Ask, taken: () => boolean, send: (m: Answer) => void) {
  // a hidden tab draws nothing on its own: let a visible one answer first
  if (document.visibilityState !== 'visible') { await wait(1500); if (taken()) return }
  try {
    const { mimeType, data } = await make(q)
    const parts = Math.max(1, Math.ceil(data.length / PART))
    for (let i = 0; i < parts; i++) send({ type: 'answer', id: q.id, by: me, mimeType, data: data.slice(i * PART, (i + 1) * PART), part: i, parts })
  } catch (e) {
    send({ type: 'answer', id: q.id, by: me, error: (e as Error).message })
  }
}

async function make(q: Ask): Promise<{ mimeType: string; data: string }> {
  const s = useStore.getState()
  if (!s.plan) throw new Error('the project is still loading')
  if (q.what === 'plan') return { mimeType: 'image/png', data: await raster(toSVG(s.plan, s.design, q.level ?? s.levelId)) }
  return in3D(async () => {
    if (q.what === 'glb' || q.what === 'usdz') {
      const bytes = await modelBytes(q.what)
      return { mimeType: q.what === 'glb' ? 'model/gltf-binary' : 'model/vnd.usdz+zip', data: await base64(new Blob([bytes])) }
    }
    if (q.what === 'render') {
      useStore.setState({ renderSamples: q.samples ?? 64, renderMode: true })
      try {
        // converged, or as far as it got in 45 s: the agent is waiting
        for (let t = 0; t < 450 && (useStore.getState().renderBusy || useStore.getState().renderProgress < 0.999); t++) await wait(100)
        return shot()
      } finally { useStore.setState({ renderMode: false }) }
    }
    return shot()
  })
}

/** Runs with the 3D view on screen: from the plan, it switches there and back. */
async function in3D<T>(fn: () => Promise<T>): Promise<T> {
  const was = useStore.getState().mode
  if (was === 'plan') useStore.getState().setMode('design')
  try {
    for (let t = 0; t < 100 && !sceneRef.capture; t++) await wait(100)
    if (!sceneRef.capture) throw new Error('the 3D view did not start in this tab')
    if (was === 'plan') await wait(800) // the house's meshes and textures arrive over a few frames
    return await fn()
  } finally { if (was === 'plan') useStore.getState().setMode('plan') }
}

/** The 3D view as it is on screen, no bigger than SIDE. */
async function shot() {
  const src = await load(sceneRef.capture!('image/png'))
  return { mimeType: 'image/jpeg', data: draw(src, src.width, src.height, 'image/jpeg') }
}

/** A plan drawing, white paper and dark ink, as a PNG. */
async function raster(svg: string) {
  const [, , w, h] = (/viewBox="([^"]+)"/.exec(svg)?.[1] ?? '0 0 1 1').split(' ').map(Number)
  const url = URL.createObjectURL(new Blob([svg.replace(/ width="[^"]+" height="[^"]+"/, ` width="${w * 100}" height="${h * 100}"`)], { type: 'image/svg+xml' }))
  try { return draw(await load(url), w, h, 'image/png') } finally { URL.revokeObjectURL(url) }
}

const load = (src: string) => new Promise<HTMLImageElement>((ok, fail) => {
  const img = new Image()
  img.onload = () => ok(img)
  img.onerror = () => fail(new Error('the picture could not be drawn'))
  img.src = src
})

function draw(img: HTMLImageElement, w: number, h: number, type: string) {
  const k = SIDE / Math.max(w, h), c = document.createElement('canvas')
  c.width = Math.round(w * k); c.height = Math.round(h * k)
  c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height)
  return c.toDataURL(type, 0.85).split(',')[1]
}

const base64 = (b: Blob) => new Promise<string>((ok, fail) => {
  const r = new FileReader()
  r.onload = () => ok(String(r.result).split(',')[1] ?? '')
  r.onerror = () => fail(r.error)
  r.readAsDataURL(b)
})
