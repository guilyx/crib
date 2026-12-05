// Procedural floor/wall textures drawn on canvases — no asset downloads needed.
import * as THREE from 'three'
import type { FloorMaterialId } from './types'
import { tk } from './i18n'

export const FLOOR_LABELS: Record<FloorMaterialId, string> = {
  parquet: tk('Parquet chêne'), laminate: tk('Stratifié clair'), tile: tk('Carrelage gris'), tile_dark: tk('Carrelage noir'),
  tile_pattern: tk('Carrelage rétro'), concrete: tk('Béton'), carpet: tk('Moquette'), stone: tk('Pierre'),
}

const cache = new Map<string, THREE.Texture>()
const canvases = new Map<string, { canvas: HTMLCanvasElement; metres: number }>()

function canvasTexture(id: string, size: number, metres: number, draw: (ctx: CanvasRenderingContext2D, s: number) => void) {
  const key = `${id}`
  if (cache.has(key)) return cache.get(key)!
  const c = document.createElement('canvas')
  c.width = c.height = size
  const ctx = c.getContext('2d')!
  draw(ctx, size)
  const t = new THREE.CanvasTexture(c)
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.repeat.set(1 / metres, 1 / metres)
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 8
  cache.set(key, t)
  canvases.set(key, { canvas: c, metres })
  return t
}

/**
 * Derive a tangent-space normal map from a colour texture by treating its luminance as a height
 * field. Cheap, offline, and enough to give planks, grout lines and plaster real relief under
 * grazing light — the single biggest step from "flat CAD" to "photographed room".
 */
function derivedNormal(id: string, strength: number): THREE.Texture | null {
  const key = `${id}:n`
  if (cache.has(key)) return cache.get(key)!
  const src = canvases.get(id)
  if (!src) return null
  const s = src.canvas.width
  const sctx = src.canvas.getContext('2d')!
  const px = sctx.getImageData(0, 0, s, s).data
  const lum = new Float32Array(s * s)
  for (let i = 0; i < s * s; i++) lum[i] = (px[i * 4] * 0.299 + px[i * 4 + 1] * 0.587 + px[i * 4 + 2] * 0.114) / 255
  const out = document.createElement('canvas')
  out.width = out.height = s
  const octx = out.getContext('2d')!
  const img = octx.createImageData(s, s)
  const at = (x: number, y: number) => lum[((y + s) % s) * s + ((x + s) % s)]
  for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
    const dx = (at(x + 1, y) - at(x - 1, y)) * strength
    const dy = (at(x, y + 1) - at(x, y - 1)) * strength
    const len = Math.hypot(dx, dy, 1)
    const i = (y * s + x) * 4
    img.data[i] = ((-dx / len) * 0.5 + 0.5) * 255
    img.data[i + 1] = ((-dy / len) * 0.5 + 0.5) * 255
    img.data[i + 2] = (1 / len) * 255
    img.data[i + 3] = 255
  }
  octx.putImageData(img, 0, 0)
  const t = new THREE.CanvasTexture(out)
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.repeat.set(1 / src.metres, 1 / src.metres)
  t.anisotropy = 8
  cache.set(key, t)
  return t
}

/** Roughness map from the same luminance: darker (grout, gaps, grain) reads as rougher. */
function derivedRoughness(id: string, lo: number, hi: number): THREE.Texture | null {
  const key = `${id}:r${lo}${hi}`
  if (cache.has(key)) return cache.get(key)!
  const src = canvases.get(id)
  if (!src) return null
  const s = src.canvas.width
  const px = src.canvas.getContext('2d')!.getImageData(0, 0, s, s).data
  const out = document.createElement('canvas')
  out.width = out.height = s
  const octx = out.getContext('2d')!
  const img = octx.createImageData(s, s)
  for (let i = 0; i < s * s; i++) {
    const l = (px[i * 4] * 0.299 + px[i * 4 + 1] * 0.587 + px[i * 4 + 2] * 0.114) / 255
    const r = Math.round((hi + (lo - hi) * l) * 255)
    img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = r
    img.data[i * 4 + 3] = 255
  }
  octx.putImageData(img, 0, 0)
  const t = new THREE.CanvasTexture(out)
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.repeat.set(1 / src.metres, 1 / src.metres)
  cache.set(key, t)
  return t
}

const rnd = (seed: number) => { let s = seed; return () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646 } }

function planks(ctx: CanvasRenderingContext2D, s: number, base: [number, number, number], variance: number, plankW: number, plankL: number, seed = 7) {
  const r = rnd(seed)
  ctx.fillStyle = `rgb(${base.join(',')})`
  ctx.fillRect(0, 0, s, s)
  const rows = Math.round(s / plankW)
  for (let row = 0; row < rows; row++) {
    let x = -r() * plankL
    while (x < s) {
      const v = (r() - 0.5) * variance
      ctx.fillStyle = `rgb(${base.map((c) => Math.round(Math.min(255, Math.max(0, c + v)))).join(',')})`
      ctx.fillRect(x, row * plankW, plankL - 2, plankW - 2)
      // grain
      ctx.strokeStyle = 'rgba(0,0,0,0.08)'
      for (let g = 0; g < 4; g++) {
        ctx.beginPath()
        const y = row * plankW + r() * plankW
        ctx.moveTo(x, y); ctx.lineTo(x + plankL, y + (r() - 0.5) * 6); ctx.stroke()
      }
      x += plankL
    }
  }
}

function tiles(ctx: CanvasRenderingContext2D, s: number, color: string, grout: string, n: number, variance = 12, seed = 3) {
  const r = rnd(seed)
  ctx.fillStyle = grout
  ctx.fillRect(0, 0, s, s)
  const t = s / n
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    const c = new THREE.Color(color)
    const v = (r() - 0.5) * (variance / 255)
    c.offsetHSL(0, 0, v)
    ctx.fillStyle = `#${c.getHexString()}`
    ctx.fillRect(i * t + 1.5, j * t + 1.5, t - 3, t - 3)
  }
}

/**
 * Smooth, multi-octave value noise — not per-pixel random.
 *
 * White noise looks fine as a colour map and catastrophic as a height field: deriving a normal map
 * from it makes every texel its own micro-facet, which reads as permanent grain on walls (and
 * survives any amount of path tracing, because it is real geometry detail, not sampling noise).
 * Real plaster undulates over centimetres, so the noise is built from a few smooth octaves.
 */
function noise(ctx: CanvasRenderingContext2D, s: number, color: string, amount: number, seed = 11) {
  ctx.fillStyle = color
  ctx.fillRect(0, 0, s, s)
  const field = new Float32Array(s * s)
  let weight = 0
  for (const [cells, gain] of [[4, 1], [8, 0.55], [16, 0.3], [32, 0.16]] as const) {
    const r = rnd(seed + cells)
    const grid = new Float32Array((cells + 1) * (cells + 1))
    for (let i = 0; i < grid.length; i++) grid[i] = r() - 0.5
    const step = s / cells
    for (let y = 0; y < s; y++) {
      const gy = y / step, y0 = Math.floor(gy), fy = gy - y0
      const sy = fy * fy * (3 - 2 * fy)
      for (let x = 0; x < s; x++) {
        const gx = x / step, x0 = Math.floor(gx), fx = gx - x0
        const sx = fx * fx * (3 - 2 * fx)
        const a = grid[y0 * (cells + 1) + x0], b = grid[y0 * (cells + 1) + x0 + 1]
        const c = grid[(y0 + 1) * (cells + 1) + x0], d = grid[(y0 + 1) * (cells + 1) + x0 + 1]
        field[y * s + x] += gain * ((a + (b - a) * sx) + ((c + (d - c) * sx) - (a + (b - a) * sx)) * sy)
      }
    }
    weight += gain
  }
  const img = ctx.getImageData(0, 0, s, s)
  for (let i = 0; i < s * s; i++) {
    const v = (field[i] / weight) * amount
    img.data[i * 4] += v; img.data[i * 4 + 1] += v; img.data[i * 4 + 2] += v
  }
  ctx.putImageData(img, 0, 0)
}

export function floorTexture(id: FloorMaterialId): THREE.Texture {
  switch (id) {
    case 'parquet': return canvasTexture(id, 512, 2, (c, s) => planks(c, s, [178, 132, 84], 40, 40, 200))
    case 'laminate': return canvasTexture(id, 512, 2, (c, s) => planks(c, s, [214, 186, 140], 24, 56, 260, 5))
    case 'tile': return canvasTexture(id, 512, 1.2, (c, s) => tiles(c, s, '#bfc0bd', '#9a9b98', 2, 14))
    case 'tile_dark': return canvasTexture(id, 512, 0.9, (c, s) => tiles(c, s, '#2a2a2e', '#55555a', 3, 10))
    case 'tile_pattern': return canvasTexture(id, 512, 0.8, (c, s) => {
      tiles(c, s, '#7a4b30', '#5a3520', 4, 30)
      const t = s / 4
      c.fillStyle = 'rgba(230,200,160,0.55)'
      for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) if ((i + j) % 2) c.fillRect(i * t + 4, j * t + 4, t - 8, t - 8)
    })
    case 'concrete': return canvasTexture(id, 512, 3, (c, s) => noise(c, s, '#9a9a96', 34))
    case 'carpet': return canvasTexture(id, 512, 1.2, (c, s) => noise(c, s, '#b9a98f', 20, 9))
    case 'stone': return canvasTexture(id, 512, 1.5, (c, s) => tiles(c, s, '#a89f92', '#7d766c', 3, 26, 21))
  }
}

export function wallTexture(): THREE.Texture {
  return canvasTexture('wall', 256, 2.5, (c, s) => noise(c, s, '#ffffff', 7, 4))
}

/** One instance per argument: forty windows share one glass material, not forty copies. */
function shared<A extends unknown[], M extends THREE.Material>(make: (...a: A) => M) {
  const made = new Map<string, M>()
  return (...a: A): M => {
    const k = JSON.stringify(a)
    let m = made.get(k)
    if (!m) made.set(k, (m = make(...a)))
    return m
  }
}

export const materials = {
  // real glazing: transmissive rather than merely see-through, so light actually enters the room
  // (the path tracer treats opacity as an occluder, which left interiors black)
  glass: shared(() => new THREE.MeshPhysicalMaterial({
    color: '#ffffff', roughness: 0.03, metalness: 0, transmission: 0.98, thickness: 0.006,
    ior: 1.5, specularIntensity: 1, envMapIntensity: 1, side: THREE.DoubleSide,
  })),
  frame: shared((color: string = '#4a4f57') => new THREE.MeshStandardMaterial({ color, roughness: 0.6 })),
  roof: () => new THREE.MeshStandardMaterial({ color: '#4d4a47', roughness: 0.9, side: THREE.DoubleSide }),
  ground: () => new THREE.MeshStandardMaterial({ color: '#5f8a4a', roughness: 1 }),
  driveway: () => new THREE.MeshStandardMaterial({ color: '#8b8b86', roughness: 1 }),
  exteriorWall: () => new THREE.MeshStandardMaterial({ color: '#e9e6df', roughness: 0.95 }),
}

// ---- PBR materials -----------------------------------------------------------------------
/** Per-surface finish: how rough it is, how much relief, and how strongly it picks up the room IBL. */
const FLOOR_FINISH: Record<FloorMaterialId, { rough: [number, number]; normal: number; env: number; clear?: number }> = {
  parquet: { rough: [0.42, 0.68], normal: 1.6, env: 0.9, clear: 0.25 },
  laminate: { rough: [0.32, 0.55], normal: 1.2, env: 1.0, clear: 0.35 },
  tile: { rough: [0.12, 0.35], normal: 2.2, env: 1.2, clear: 0.4 },
  tile_dark: { rough: [0.10, 0.30], normal: 2.4, env: 1.3, clear: 0.5 },
  tile_pattern: { rough: [0.25, 0.5], normal: 2.2, env: 1.0, clear: 0.25 },
  concrete: { rough: [0.7, 0.95], normal: 1.4, env: 0.6 },
  carpet: { rough: [0.95, 1.0], normal: 2.8, env: 0.25 },
  stone: { rough: [0.55, 0.85], normal: 2.6, env: 0.7 },
}

const floorMats = new Map<string, THREE.Material>()

/** Full PBR floor material: colour + derived relief + varying roughness, and a clear coat on
 *  the polished finishes so they catch window reflections the way a real floor does. */
export function floorMaterial(id: FloorMaterialId): THREE.Material {
  const hit = floorMats.get(id)
  if (hit) return hit
  const f = FLOOR_FINISH[id]
  const map = floorTexture(id)
  const m = new THREE.MeshPhysicalMaterial({
    map,
    normalMap: derivedNormal(id, f.normal) ?? undefined,
    normalScale: new THREE.Vector2(1, 1),
    roughnessMap: derivedRoughness(id, f.rough[0], f.rough[1]) ?? undefined,
    roughness: 1,
    metalness: 0,
    envMapIntensity: f.env,
    clearcoat: f.clear ?? 0,
    clearcoatRoughness: 0.25,
  })
  floorMats.set(id, m)
  return m
}

const wallMats = new Map<string, THREE.Material>()

/** Painted plaster: subtle relief, matte, picks up bounce light from the environment. */
export function wallMaterial(color: string, opts: { xray?: boolean } = {}): THREE.Material {
  const key = `${color}:${opts.xray ? 1 : 0}`
  const hit = wallMats.get(key)
  if (hit) return hit
  wallTexture() // ensure the canvas exists before deriving from it
  const m = new THREE.MeshStandardMaterial({
    color,
    map: wallTexture(),
    normalMap: derivedNormal('wall', 0.35) ?? undefined,
    roughness: 0.95,
    metalness: 0,
    envMapIntensity: 0.9,
    transparent: opts.xray,
    opacity: opts.xray ? 0.28 : 1,
    depthWrite: !opts.xray,
  })
  wallMats.set(key, m)
  return m
}

/** Ceiling: flat white, slightly brighter than walls so rooms read correctly under IBL. */
export const ceilingMaterial = shared(() => new THREE.MeshStandardMaterial({ color: '#f8f7f4', roughness: 1, metalness: 0, envMapIntensity: 0.7, side: THREE.DoubleSide }))

/** Skirting board — a small detail that reads as "real interior" more than any texture. */
export const skirtingMaterial = shared(() => new THREE.MeshStandardMaterial({ color: '#f2efe9', roughness: 0.55, envMapIntensity: 1.0 }))
