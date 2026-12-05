// Getting work out of the app: the 3D model, the plan sheet, and what is on screen.
import * as THREE from 'three'
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js'
import { sceneRef } from '../three/Scene'
import { inventory, inventoryCSV } from './inventory'
import type { Design, HousePlan } from './types'

function download(blob: Blob, name: string) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 5000)
}

const stamp = () => new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')

/** The building and its furniture as a .glb — opens in Blender, SketchUp, Twinmotion, macOS Preview. */
export async function exportGLB(projectName: string) {
  const scene = sceneRef.scene
  if (!scene) throw new Error('scène non prête')
  // the sky dome, splats, gizmos and helpers are viewport furniture, not the model
  const hidden: THREE.Object3D[] = []
  scene.traverse((o: THREE.Object3D) => {
    const skip = o.userData?.noPathTrace || o.type === 'Sky' || !!(o as { splatMesh?: unknown }).splatMesh ||
      ((o as THREE.Mesh).isMesh && ((o as THREE.Mesh).material as THREE.Material)?.type === 'ShaderMaterial')
    if (skip && o.visible) { o.visible = false; hidden.push(o) }
  })
  try {
    const glb = await new Promise<ArrayBuffer>((res, rej) => {
      new GLTFExporter().parse(scene, (r) => res(r as ArrayBuffer), rej, { binary: true, onlyVisible: true })
    })
    download(new Blob([glb], { type: 'model/gltf-binary' }), `${projectName}-${stamp()}.glb`)
  } finally {
    for (const o of hidden) o.visible = true
  }
}

/** What is on screen right now, at full canvas resolution. */
export function exportViewPNG(projectName: string) {
  const canvas = document.querySelector('canvas')
  if (!canvas) throw new Error('vue 3D non active')
  canvas.toBlob((b) => { if (b) download(b, `${projectName}-vue-${stamp()}.png`) }, 'image/png')
}

/** The 2D plan, as a vector sheet that prints at any size. */
export function exportPlanSVG(projectName: string) {
  const svg = document.querySelector('svg')
  if (!svg) throw new Error('plan non affiché')
  const clone = svg.cloneNode(true) as SVGSVGElement
  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg')
  const bg = document.createElementNS('http://www.w3.org/2000/svg', 'rect')
  const vb = (clone.getAttribute('viewBox') ?? '0 0 10 10').split(' ')
  bg.setAttribute('x', vb[0]); bg.setAttribute('y', vb[1])
  bg.setAttribute('width', vb[2]); bg.setAttribute('height', vb[3])
  bg.setAttribute('fill', '#0f1115')
  clone.insertBefore(bg, clone.firstChild)
  download(new Blob([new XMLSerializer().serializeToString(clone)], { type: 'image/svg+xml' }), `${projectName}-plan-${stamp()}.svg`)
}

/** The whole project as JSON: plan + design, enough to reproduce it anywhere. */
export function exportProjectJSON(projectName: string, data: unknown) {
  download(new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' }), `${projectName}-${stamp()}.json`)
}

/** The furniture list as a spreadsheet: level, room, piece, quantity, size, colour. */
export function exportFurnitureCSV(projectName: string, plan: HousePlan, design: Design) {
  download(new Blob([inventoryCSV(inventory(plan, design))], { type: 'text/csv;charset=utf-8' }), `${projectName}-furniture-${stamp()}.csv`)
}
