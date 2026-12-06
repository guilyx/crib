// Getting work out of the app: the 3D model, the plan sheet, and what is on screen.
import * as THREE from 'three'
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js'
import { USDZExporter } from 'three/examples/jsm/exporters/USDZExporter.js'
import { sceneRef } from '../three/Scene'
import { toDXF, toIFC, toSVG } from './cad'
import { inventory, inventoryCSV } from './inventory'
import { sheetHTML } from './sheet'
import type { Design, HousePlan } from './types'

function download(blob: Blob, name: string) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 5000)
}

const stamp = () => new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')

/** The model alone: the sky dome, splats, gizmos and helpers are viewport furniture, not the house. */
async function modelOnly<T>(fn: (scene: THREE.Scene) => Promise<T>): Promise<T> {
  const scene = sceneRef.scene
  if (!scene) throw new Error('scène non prête')
  const hidden: THREE.Object3D[] = []
  scene.traverse((o: THREE.Object3D) => {
    const skip = o.userData?.noPathTrace || o.type === 'Sky' || !!(o as { splatMesh?: unknown }).splatMesh ||
      ((o as THREE.Mesh).isMesh && ((o as THREE.Mesh).material as THREE.Material)?.type === 'ShaderMaterial')
    if (skip && o.visible) { o.visible = false; hidden.push(o) }
  })
  try { return await fn(scene) } finally { for (const o of hidden) o.visible = true }
}

/** The building and its furniture as a .glb — opens in Blender, SketchUp, Twinmotion, macOS Preview. */
export async function exportGLB(projectName: string) {
  const glb = await modelOnly((s) => new GLTFExporter().parseAsync(s, { binary: true, onlyVisible: true }) as Promise<ArrayBuffer>)
  download(new Blob([glb], { type: 'model/gltf-binary' }), `${projectName}-${stamp()}.glb`)
}

/** The house in augmented reality, life size on the floor: straight into AR Quick Look where there is
 *  one, a .usdz file anywhere else. */
export async function exportUSDZ(projectName: string) {
  const usdz = await modelOnly((s) => new USDZExporter().parseAsync(s, { quickLookCompatible: true }))
  const blob = new Blob([usdz], { type: 'model/vnd.usdz+zip' })
  // Safari on iPhone, iPad and Vision Pro opens a .usdz link marked rel="ar" in AR Quick Look
  if (!document.createElement('a').relList.supports('ar')) return download(blob, `${projectName}-${stamp()}.usdz`)
  const a = document.createElement('a')
  a.rel = 'ar'
  a.href = URL.createObjectURL(blob)
  a.appendChild(document.createElement('img')) // Quick Look only answers a link that holds an image
  a.click()
}

/** What is on screen right now, at full canvas resolution. */
export async function exportViewPNG(projectName: string) {
  if (!sceneRef.capture) throw new Error('vue 3D non active')
  download(await (await fetch(sceneRef.capture('image/png'))).blob(), `${projectName}-vue-${stamp()}.png`)
}

/** One level's plan as a vector drawing at 1:50, white paper and dark ink. */
export function exportPlanSVG(projectName: string, plan: HousePlan, design: Design, levelId: string) {
  download(new Blob([toSVG(plan, design, levelId)], { type: 'image/svg+xml' }), `${projectName}-plan-${stamp()}.svg`)
}

/** The plan as a DXF drawing for AutoCAD, LibreCAD, DraftSight — what a contractor asks for. */
export function exportDXF(projectName: string, plan: HousePlan, design: Design) {
  // one byte per character: a Blob of the string would be UTF-8 and garble the accents
  download(new Blob([Uint8Array.from(toDXF(plan, design), (c) => c.charCodeAt(0))], { type: 'image/vnd.dxf' }), `${projectName}-${stamp()}.dxf`)
}

/** The building as an IFC4 model for BIM tools (Revit, Archicad, BlenderBIM/Bonsai, Solibri). */
export function exportIFC(projectName: string, plan: HousePlan, design: Design) {
  download(new Blob([toIFC(plan, design)], { type: 'application/x-step' }), `${projectName}-${stamp()}.ifc`)
}

/** The project sheet (plans, a view, the furniture and its cost) through the print dialog, where
 *  "Save as PDF" makes the PDF. A hidden frame prints it, so no pop-up blocker gets in the way. */
export function printSheet(plan: HousePlan, design: Design) {
  const view = sceneRef.capture?.('image/jpeg', 0.85)
  const f = document.createElement('iframe')
  f.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0'
  f.srcdoc = sheetHTML(plan, design, { view })
  return new Promise<void>((res) => {
    f.onload = () => {
      const w = f.contentWindow!
      w.addEventListener('afterprint', () => f.remove())
      w.focus()
      w.print()
      res()
    }
    document.body.appendChild(f)
  })
}

/** The whole project as JSON: plan + design, enough to reproduce it anywhere. */
export function exportProjectJSON(projectName: string, data: unknown) {
  download(new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' }), `${projectName}-${stamp()}.json`)
}

/** The furniture list as a spreadsheet: level, room, piece, quantity, size, colour. */
export function exportFurnitureCSV(projectName: string, plan: HousePlan, design: Design) {
  download(new Blob([inventoryCSV(inventory(plan, design))], { type: 'text/csv;charset=utf-8' }), `${projectName}-furniture-${stamp()}.csv`)
}
