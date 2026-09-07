import { useMemo, useRef } from 'react'
import * as THREE from 'three'
import { TransformControls } from '@react-three/drei'
import { useStore } from '../store/useStore'
import { CATALOG, type CatalogEntry } from '../lib/catalog'
import type { DesignItem } from '../lib/types'
import type { ThreeEvent } from '@react-three/fiber'

const matCache = new Map<string, THREE.MeshStandardMaterial>()
function mat(color: string, rough = 0.7) {
  const k = `${color}|${rough}`
  let m = matCache.get(k)
  if (!m) { m = new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: 0.02 }); matCache.set(k, m) }
  return m
}

export function CatalogModel({ entry, color }: { entry: CatalogEntry; color?: string }) {
  const tint = color ?? entry.color
  return (
    <group>
      {entry.parts.map((p, i) => {
        const c = p.tint ? tint : (p.color ?? '#999')
        const m = c.startsWith('rgba') ? new THREE.MeshStandardMaterial({ color: '#000', transparent: true, opacity: 0.15 }) : mat(c, p.rough ?? 0.7)
        return p.kind === 'box' ? (
          <mesh key={i} position={p.pos} material={m} castShadow receiveShadow><boxGeometry args={p.size} /></mesh>
        ) : (
          <mesh key={i} position={p.pos} material={m} castShadow receiveShadow><cylinderGeometry args={[p.size[0], p.size[2], p.size[1], 24]} /></mesh>
        )
      })}
    </group>
  )
}

function Item({ item }: { item: DesignItem }) {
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
  }
  const gizmo = selected && mode === 'design' && tool !== 'select' && tool !== 'measure'
  const body = (
    <group ref={ref} position={item.position} rotation={[0, item.rotationY, 0]} scale={item.scale} onClick={onClick}>
      <CatalogModel entry={entry} color={item.color} />
      {selected && (
        <mesh position={[0, entry.size[1] / 2, 0]} material={outline}><boxGeometry args={[entry.size[0] + 0.05, entry.size[1] + 0.05, entry.size[2] + 0.05]} /></mesh>
      )}
    </group>
  )
  return gizmo ? (
    <TransformControls
      object={ref as unknown as React.RefObject<THREE.Object3D>}
      mode={tool as 'translate' | 'rotate' | 'scale'}
      showY={tool !== 'translate'} showX={tool !== 'rotate'} showZ={tool !== 'rotate'}
      translationSnap={0.05} rotationSnap={Math.PI / 12} scaleSnap={0.05}
      onMouseUp={commit} size={0.8}>
      {body}
    </TransformControls>
  ) : body
}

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
