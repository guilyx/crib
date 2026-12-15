import { useSun } from './Rendering'
import { lazy, memo, Suspense, useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { Gizmo } from './Gizmo'
import { issuesOf, useStore } from '../store/useStore'
import { CATALOG, DRAG_TYPE, type CatalogEntry, type Material } from '../lib/catalog'
import type { DesignItem } from '../lib/types'
import { useThree, type ThreeEvent } from '@react-three/fiber'
import { boxGeometry, mergeAll } from '../lib/merge'
import { dataUrl } from '../lib/api'

const ImportedModel = lazy(() => import('./Model'))

const matCache = new Map<string, THREE.Material>()
/** Glass is truly transmissive only in the path trace. In the live view transmission makes three
 *  draw every opaque mesh a second time, each frame, for a refraction nobody notices at this size. */
const glass = new Set<THREE.MeshPhysicalMaterial>()
let traced = false
function setGlass(m: THREE.MeshPhysicalMaterial, on: boolean) {
  m.transmission = on ? 0.94 : 0
  m.transparent = !on
  m.opacity = on ? 1 : 0.22
  m.depthWrite = on
  m.needsUpdate = true
}
/** see-through parts (rgba colours): one shared material instead of a new one per part per render */
const ghost = new THREE.MeshStandardMaterial({ color: '#000', transparent: true, opacity: 0.15 })

/**
 * Furniture finishes. Flat colours are what makes a 3D room look like a diagram; upholstery with
 * sheen, wood with a little clear coat, brushed metal and glossy ceramic are what make it look
 * photographed — and they cost nothing at runtime.
 */
function mat(color: string, rough = 0.7, kind: Material = 'matte'): THREE.Material {
  const key = `${color}|${rough}|${kind}`
  const hit = matCache.get(key)
  if (hit) return hit
  const c = new THREE.Color(color)
  let m: THREE.Material
  switch (kind) {
    case 'fabric':
      m = new THREE.MeshPhysicalMaterial({
        color, roughness: 0.96, metalness: 0, envMapIntensity: 0.75,
        sheen: 0.55, sheenRoughness: 0.8, sheenColor: c.clone().lerp(new THREE.Color('#ffffff'), 0.45),
      })
      break
    case 'wood':
      m = new THREE.MeshPhysicalMaterial({
        color, roughness: 0.45, metalness: 0, envMapIntensity: 1,
        clearcoat: 0.3, clearcoatRoughness: 0.35,
      })
      break
    case 'metal':
      m = new THREE.MeshStandardMaterial({ color, metalness: 0.92, roughness: 0.3, envMapIntensity: 1.3 })
      break
    case 'ceramic':
      m = new THREE.MeshPhysicalMaterial({ color, roughness: 0.08, metalness: 0, clearcoat: 0.7, clearcoatRoughness: 0.06, envMapIntensity: 1.3 })
      break
    case 'glass':
      m = new THREE.MeshPhysicalMaterial({ color: '#eaf2ff', roughness: 0.04, metalness: 0, thickness: 0.01, ior: 1.5 })
      glass.add(m as THREE.MeshPhysicalMaterial)
      setGlass(m as THREE.MeshPhysicalMaterial, traced)
      break
    case 'screen':
      m = new THREE.MeshPhysicalMaterial({ color: '#0a0c11', roughness: 0.14, metalness: 0.15, clearcoat: 1, clearcoatRoughness: 0.04, envMapIntensity: 1.4 })
      break
    case 'gloss':
      m = new THREE.MeshPhysicalMaterial({ color, roughness: 0.2, metalness: 0.05, clearcoat: 0.8, clearcoatRoughness: 0.12, envMapIntensity: 1.2 })
      break
    case 'plant':
      m = new THREE.MeshPhysicalMaterial({ color, roughness: 0.6, sheen: 0.3, sheenRoughness: 0.5, envMapIntensity: 0.9 })
      break
    default:
      m = new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: 0.02, envMapIntensity: 0.9 })
  }
  matCache.set(key, m)
  return m
}

/**
 * One mesh per material per catalog model rather than one per part: a sofa is a dozen boxes but
 * three materials. The merged geometry is built once per (model, tint) and shared by every copy
 * of it in the house — never disposed by React (dispose={null}) because other items use it.
 */
const modelCache = new Map<string, { geometry: THREE.BufferGeometry; material: THREE.Material }[]>()

function modelBatches(entry: CatalogEntry, tint: string) {
  const key = `${entry.id}|${tint}`
  const hit = modelCache.get(key)
  if (hit) return hit
  const byMat = new Map<THREE.Material, THREE.BufferGeometry[]>()
  for (const p of entry.parts) {
    const c = p.tint ? tint : (p.color ?? '#999')
    const m = c.startsWith('rgba') ? ghost : mat(c, p.rough ?? 0.7, p.mat ?? 'matte')
    const g = p.kind === 'box'
      ? boxGeometry({ center: p.pos, size: p.size })
      : new THREE.CylinderGeometry(p.size[0], p.size[2], p.size[1], 24).translate(p.pos[0], p.pos[1], p.pos[2])
    const list = byMat.get(m)
    if (list) list.push(g)
    else byMat.set(m, [g])
  }
  const out = [...byMat].map(([material, geos]) => ({ material, geometry: mergeAll(geos)! }))
  modelCache.set(key, out)
  return out
}

export function CatalogModel({ entry, color }: { entry: CatalogEntry; color?: string }) {
  const batches = modelBatches(entry, color ?? entry.color)
  return (
    <group>
      {batches.map((b, i) => (
        <mesh key={i} geometry={b.geometry} material={b.material} castShadow receiveShadow dispose={null} />
      ))}
    </group>
  )
}

/** Memoised: an item re-renders only when its own record changes (the store shares unchanged
 *  items between edits), not when any other item on the floor moves. */
/** Lamps that get a real light each; past this they still glow, the frame rate matters more. */
const MAX_LAMPS = 10
const BULB = '#ffd9a8'

/** The part of a lamp that shines, and the light it gives the room. */
function Glow({ entry, bulb, lit, real }: { entry: CatalogEntry; bulb: DesignItem['light']; lit: boolean; real: boolean }) {
  const g = entry.light!.glow
  const color = bulb?.color ?? BULB
  const power = entry.light!.power * (bulb?.power ?? 1)
  const material = useMemo(() => new THREE.MeshStandardMaterial({ color: '#f7f3ea', roughness: 0.6, emissive: new THREE.Color(color), emissiveIntensity: lit ? 1.2 + 2.2 * power : 0 }), [color, power, lit])
  useEffect(() => () => material.dispose(), [material])
  return (
    <group position={g.pos}>
      <mesh material={material}>{g.kind === 'box' ? <boxGeometry args={g.size} /> : <cylinderGeometry args={[g.size[0], g.size[2], g.size[1], 24]} />}</mesh>
      {lit && real && <pointLight color={color} intensity={2.6 * power} distance={8} decay={2} />}
    </group>
  )
}

const Item = memo(function Item({ item, lit = false, real = false }: { item: DesignItem; lit?: boolean; real?: boolean }) {
  // cheap per item: no lookup over the whole design, the item is here so it exists
  const selected = useStore((s) => s.selectedId === item.id || (s.multi.includes(item.id) && s.multi.includes(s.selectedId ?? '')))
  const primary = useStore((s) => s.selectedId === item.id)
  // 2 = it does not fit, 1 = it fits but the room works less well
  const bad = useStore((s) => { const l = issuesOf(s).get(item.id); return l ? (l.some((i) => !i.soft) ? 2 : 1) : 0 })
  const mode = useStore((s) => s.mode)
  const tool = useStore((s) => s.tool)
  const select = useStore((s) => s.select)
  const updateItem = useStore((s) => s.updateItem)
  const houseId = useStore((s) => s.houseId)
  const entry = CATALOG[item.catalog]
  const ref = useRef<THREE.Group>(null)
  const outline = useMemo(() => new THREE.MeshBasicMaterial({ color: '#f5b942', wireframe: true }), [])
  const warn = useMemo(() => new THREE.MeshBasicMaterial({ color: '#ef4444', wireframe: true }), [])
  const advice = useMemo(() => new THREE.MeshBasicMaterial({ color: '#f59e0b', wireframe: true }), [])
  if (!entry) return null

  const onClick = (e: ThreeEvent<MouseEvent>) => {
    if (mode === 'tour' || item.locked) return // a locked piece lets the click through
    e.stopPropagation()
    if (e.shiftKey || e.ctrlKey || e.metaKey) useStore.getState().toggleSelect(item.id)
    else select(item.id)
  }
  const commit = () => {
    const g = ref.current
    if (!g) return
    updateItem(item.id, { position: [g.position.x, g.position.y, g.position.z], rotationY: g.rotation.y, scale: [g.scale.x, g.scale.y, g.scale.z] })
    useStore.getState().endGesture() // each handle drag is its own undo step
  }
  // the handles act on one piece: the one picked last
  const gizmo = primary && mode === 'design' && (tool === 'translate' || tool === 'rotate' || tool === 'scale')
  return (
    <>
      <group ref={ref} position={item.position} rotation={[0, item.rotationY, 0]} scale={item.scale} onClick={onClick}>
        {entry.glb && houseId
          ? <Suspense fallback={<CatalogModel entry={entry} color={item.color} />}><ImportedModel url={dataUrl(houseId, entry.glb)} size={entry.size} fallback={<CatalogModel entry={entry} color={item.color} />} /></Suspense>
          : <CatalogModel entry={entry} color={item.color} />}
        {entry.light && <Glow entry={entry} bulb={item.light} lit={lit} real={real} />}
        {(selected || (bad && mode !== 'tour')) && (
          <mesh position={[0, entry.size[1] / 2, 0]} material={bad === 2 ? warn : bad ? advice : outline}><boxGeometry args={[entry.size[0] + 0.05, entry.size[1] + 0.05, entry.size[2] + 0.05]} /></mesh>
        )}
      </group>
      {gizmo && <Gizmo object={ref.current} mode={tool} onCommit={commit} showY={tool !== 'translate'} />}
    </>
  )
})

export function Furniture() {
  const rendering = useStore((s) => s.renderMode)
  useEffect(() => { traced = rendering; for (const m of glass) setGlass(m, rendering) }, [rendering])
  const items = useStore((s) => s.design.items)
  const plan = useStore((s) => s.plan)
  const levelId = useStore((s) => s.levelId)
  const mode = useStore((s) => s.mode)
  const showModel = useStore((s) => s.showModel)
  const lights = useStore((s) => s.lights)
  const { day } = useSun()
  if (!plan || !showModel) return null
  const curIdx = plan.levels.findIndex((l) => l.id === levelId)
  const visible = items.filter((it) => {
    if (it.hidden) return false
    if (mode === 'tour') return true
    const idx = plan.levels.findIndex((l) => l.id === it.level)
    return idx <= curIdx
  })
  // a lamp is lit when its own switch says so, else when the home's lights are (on, or auto at dusk)
  let lamps = 0
  return <>{visible.map((it) => {
    if (!CATALOG[it.catalog]?.light) return <Item key={it.id} item={it} />
    const lit = it.light?.on === false || lights === 'off' ? false : it.light?.on === true || lights === 'on' || day < 0.35
    return <Item key={it.id} item={it} lit={lit} real={lit && lamps++ < MAX_LAMPS} />
  })}</>
}

/** Furniture dragged from the catalogue lands where it is dropped, on the current level's floor,
 *  backed against a wall when one is near (as a click-placed piece would be). */
export function CatalogDrop() {
  const { gl, camera } = useThree()
  useEffect(() => {
    const el = gl.domElement
    const ray = new THREE.Raycaster(), ndc = new THREE.Vector2(), hit = new THREE.Vector3()
    const over = (e: DragEvent) => { if (e.dataTransfer?.types.includes(DRAG_TYPE)) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy' } }
    const drop = (e: DragEvent) => {
      const id = e.dataTransfer?.getData(DRAG_TYPE)
      const st = useStore.getState()
      const level = st.plan?.levels.find((l) => l.id === st.levelId)
      if (!id || !CATALOG[id] || !level || st.mode === 'tour') return
      e.preventDefault()
      const r = el.getBoundingClientRect()
      ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1)
      ray.setFromCamera(ndc, camera)
      if (ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -level.elevation), hit)) st.addItem(id, [hit.x, level.elevation, hit.z])
    }
    el.addEventListener('dragover', over)
    el.addEventListener('drop', drop)
    return () => { el.removeEventListener('dragover', over); el.removeEventListener('drop', drop) }
  }, [gl, camera])
  return null
}
