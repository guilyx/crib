import { memo, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { Gizmo } from './Gizmo'
import { useStore } from '../store/useStore'
import { CATALOG, type CatalogEntry, type Material } from '../lib/catalog'
import type { DesignItem } from '../lib/types'
import type { ThreeEvent } from '@react-three/fiber'
import { boxGeometry, mergeAll } from '../lib/merge'

const matCache = new Map<string, THREE.Material>()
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
      m = new THREE.MeshPhysicalMaterial({ color: '#eaf2ff', roughness: 0.04, metalness: 0, transmission: 0.94, thickness: 0.01, ior: 1.5 })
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
const Item = memo(function Item({ item }: { item: DesignItem }) {
  const selected = useStore((s) => s.selectedId === item.id)
  const mode = useStore((s) => s.mode)
  const tool = useStore((s) => s.tool)
  const select = useStore((s) => s.select)
  const updateItem = useStore((s) => s.updateItem)
  const entry = CATALOG[item.catalog]
  const ref = useRef<THREE.Group>(null)
  const outline = useMemo(() => new THREE.MeshBasicMaterial({ color: '#f5b942', wireframe: true }), [])
  if (!entry) return null

  const onClick = (e: ThreeEvent<MouseEvent>) => {
    if (mode === 'tour') return
    e.stopPropagation()
    select(item.id)
  }
  const commit = () => {
    const g = ref.current
    if (!g) return
    updateItem(item.id, { position: [g.position.x, g.position.y, g.position.z], rotationY: g.rotation.y, scale: [g.scale.x, g.scale.y, g.scale.z] })
    useStore.getState().endGesture() // each handle drag is its own undo step
  }
  const gizmo = selected && mode === 'design' && (tool === 'translate' || tool === 'rotate' || tool === 'scale')
  return (
    <>
      <group ref={ref} position={item.position} rotation={[0, item.rotationY, 0]} scale={item.scale} onClick={onClick}>
        <CatalogModel entry={entry} color={item.color} />
        {selected && (
          <mesh position={[0, entry.size[1] / 2, 0]} material={outline}><boxGeometry args={[entry.size[0] + 0.05, entry.size[1] + 0.05, entry.size[2] + 0.05]} /></mesh>
        )}
      </group>
      {gizmo && <Gizmo object={ref.current} mode={tool} onCommit={commit} showY={tool !== 'translate'} />}
    </>
  )
})

export function Furniture() {
  const items = useStore((s) => s.design.items)
  const plan = useStore((s) => s.plan)
  const levelId = useStore((s) => s.levelId)
  const mode = useStore((s) => s.mode)
  const showModel = useStore((s) => s.showModel)
  if (!plan || !showModel) return null
  const curIdx = plan.levels.findIndex((l) => l.id === levelId)
  const visible = items.filter((it) => {
    if (mode === 'tour') return true
    const idx = plan.levels.findIndex((l) => l.id === it.level)
    return idx <= curIdx
  })
  return <>{visible.map((it) => <Item key={it.id} item={it} />)}</>
}

/** Ghost preview following the cursor while placing */
export function PlacingGhost() {
  const placing = useStore((s) => s.placing)
  const entry = placing ? CATALOG[placing] : null
  if (!entry) return null
  return null
}
