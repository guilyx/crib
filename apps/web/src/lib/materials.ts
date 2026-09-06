// Procedural floor/wall textures drawn on canvases — no asset downloads needed.
import * as THREE from 'three'
import type { FloorMaterialId } from './types'

export const FLOOR_LABELS: Record<FloorMaterialId, string> = {
  parquet: 'Parquet chêne', laminate: 'Stratifié clair', tile: 'Carrelage gris', tile_dark: 'Carrelage noir',
  tile_pattern: 'Carrelage rétro', concrete: 'Béton', carpet: 'Moquette', stone: 'Pierre',
}

const cache = new Map<string, THREE.Texture>()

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

function noise(ctx: CanvasRenderingContext2D, s: number, color: string, amount: number, seed = 11) {
  const r = rnd(seed)
  ctx.fillStyle = color
  ctx.fillRect(0, 0, s, s)
  const img = ctx.getImageData(0, 0, s, s)
  for (let i = 0; i < img.data.length; i += 4) {
    const v = (r() - 0.5) * amount
    img.data[i] += v; img.data[i + 1] += v; img.data[i + 2] += v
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
    case 'concrete': return canvasTexture(id, 256, 3, (c, s) => noise(c, s, '#9a9a96', 40))
    case 'carpet': return canvasTexture(id, 256, 1, (c, s) => noise(c, s, '#b9a98f', 24, 9))
    case 'stone': return canvasTexture(id, 512, 1.5, (c, s) => tiles(c, s, '#a89f92', '#7d766c', 3, 26, 21))
  }
}

export function wallTexture(): THREE.Texture {
  return canvasTexture('wall', 128, 1, (c, s) => noise(c, s, '#ffffff', 10, 4))
}

export const materials = {
  glass: () => new THREE.MeshPhysicalMaterial({ color: '#cfe6ff', transparent: true, opacity: 0.35, roughness: 0.05, metalness: 0, transmission: 0.2, side: THREE.DoubleSide }),
  frame: (color = '#4a4f57') => new THREE.MeshStandardMaterial({ color, roughness: 0.6 }),
  roof: () => new THREE.MeshStandardMaterial({ color: '#4d4a47', roughness: 0.9, side: THREE.DoubleSide }),
  ground: () => new THREE.MeshStandardMaterial({ color: '#5f8a4a', roughness: 1 }),
  driveway: () => new THREE.MeshStandardMaterial({ color: '#8b8b86', roughness: 1 }),
  exteriorWall: () => new THREE.MeshStandardMaterial({ color: '#e9e6df', roughness: 0.95 }),
}
