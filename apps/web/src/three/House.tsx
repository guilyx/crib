import { useMemo } from 'react'
import * as THREE from 'three'
import { Html } from '@react-three/drei'
import { useStore, centroid } from '../store/useStore'
import type { Level, Opening, Room, HousePlan, Vec2 } from '../lib/types'
import { ceilingGeometry, floorGeometry, groundGeometry, placeOpenings, railingEdges, roofGeometry, roomAt, stairBoxes, wallPieces, type Box } from '../lib/geometry'
import { floorTexture, materials, wallTexture } from '../lib/materials'
import type { ThreeEvent } from '@react-three/fiber'

const EXT_COLOR = '#e6e2da'

function useRoomProps(room: Room) {
  const ov = useStore((s) => s.design.rooms[room.id])
  return { ...room, ...(ov ?? {}) }
}

function BoxMesh({ b, material }: { b: Box; material: THREE.Material }) {
  return (
    <mesh position={b.center} rotation={[0, b.rotY, 0]} material={material} castShadow receiveShadow>
      <boxGeometry args={b.size} />
    </mesh>
  )
}

/** Walls of one level, each piece split into two skins so each side takes its room's colour. */
function Walls({ level, plan }: { level: Level; plan: HousePlan }) {
  const xray = useStore((s) => s.xray)
  const roomOverrides = useStore((s) => s.design.rooms)
  const wallTex = useMemo(() => wallTexture(), [])
  const matCache = useMemo(() => new Map<string, THREE.Material>(), [])
  const mat = (color: string) => {
    const key = `${color}:${xray}`
    if (!matCache.has(key)) matCache.set(key, new THREE.MeshStandardMaterial({ color, map: wallTex, roughness: 0.92, transparent: xray, opacity: xray ? 0.3 : 1, depthWrite: !xray }))
    return matCache.get(key)!
  }
  const pieces = useMemo(() => {
    const out: { box: Box; color: string }[] = []
    for (const w of level.walls) {
      const H = w.height ?? level.height + (w.exterior ? level.slab : 0)
      const nx = -(w.to[1] - w.from[1]), nz = w.to[0] - w.from[0]
      const nl = Math.hypot(nx, nz) || 1
      const n: Vec2 = [nx / nl, nz / nl]
      for (const b of wallPieces(w, level.openings, level.elevation, H)) {
        for (const side of [-1, 1]) {
          const probe: Vec2 = [b.center[0] + n[0] * side * (w.thickness / 2 + 0.08), b.center[2] + n[1] * side * (w.thickness / 2 + 0.08)]
          const room = roomAt(plan, level.id, probe[0], probe[1])
          const color = room ? (roomOverrides[room.id]?.wallColor ?? room.wallColor) : EXT_COLOR
          const off = side * w.thickness / 4
          out.push({ color, box: { center: [b.center[0] + n[0] * off, b.center[1], b.center[2] + n[1] * off], size: [b.size[0], b.size[1], w.thickness / 2], rotY: b.rotY } })
        }
      }
    }
    return out
  }, [level, plan, roomOverrides])
  return <>{pieces.map((p, i) => <BoxMesh key={i} b={p.box} material={mat(p.color)} />)}</>
}

function OpeningMesh({ o, center, rotY, thickness }: { o: Opening; center: [number, number, number]; rotY: number; thickness: number }) {
  const frame = useMemo(() => materials.frame(o.exterior ? '#f4f4f4' : '#d7d3cc'), [o.exterior])
  const glass = useMemo(() => materials.glass(), [])
  const f = 0.06
  const w = o.width, h = o.height, d = thickness + 0.02
  return (
    <group position={center} rotation={[0, rotY, 0]}>
      {/* jambs + head (+ sill for windows) */}
      <mesh position={[-w / 2 + f / 2, 0, 0]} material={frame}><boxGeometry args={[f, h, d]} /></mesh>
      <mesh position={[w / 2 - f / 2, 0, 0]} material={frame}><boxGeometry args={[f, h, d]} /></mesh>
      <mesh position={[0, h / 2 - f / 2, 0]} material={frame}><boxGeometry args={[w, f, d]} /></mesh>
      {o.sill > 0 && <mesh position={[0, -h / 2 + f / 2, 0]} material={frame}><boxGeometry args={[w, f, d + 0.06]} /></mesh>}
      {(o.type === 'window' || o.type === 'french' || o.glazed) && (
        <>
          <mesh material={glass}><planeGeometry args={[w - 2 * f, h - 2 * f]} /></mesh>
          {o.width > 1 && <mesh material={frame}><boxGeometry args={[0.04, h - 2 * f, 0.04]} /></mesh>}
        </>
      )}
      {o.type === 'glassblock' && (
        <mesh><boxGeometry args={[w - 2 * f, h - 2 * f, thickness]} /><meshPhysicalMaterial color="#dfeeff" transparent opacity={0.6} roughness={0.4} /></mesh>
      )}
      {o.type === 'door' && !o.glazed && (
        // leaf, open at ~80° against the wall so the tour can pass
        <group position={[-w / 2 + f, 0, thickness / 2]} rotation={[0, -1.52, 0]}>
          <mesh position={[(w - 2 * f) / 2, 0, 0]}><boxGeometry args={[w - 2 * f, h - f, 0.04]} /><meshStandardMaterial color={o.exterior ? '#7a1f2b' : '#e9e7e2'} roughness={0.6} /></mesh>
        </group>
      )}
      {o.type === 'garage' && (
        <mesh position={[0, 0, 0]}><boxGeometry args={[w - 2 * f, h - f, 0.05]} /><meshStandardMaterial color="#cfd3d6" roughness={0.7} /></mesh>
      )}
    </group>
  )
}

function Floor({ room, level, onPick }: { room: Room; level: Level; onPick: (e: ThreeEvent<PointerEvent>, room: Room) => void }) {
  const r = useRoomProps(room)
  const geo = useMemo(() => floorGeometry(room, level), [room, level])
  const tex = useMemo(() => floorTexture(r.floor), [r.floor])
  const setHover = useStore((s) => s.setHoverRoom)
  return (
    <mesh geometry={geo} position={[0, level.elevation + 0.001, 0]} receiveShadow
      onPointerDown={(e) => onPick(e, room)}
      onPointerOver={(e) => { e.stopPropagation(); setHover(room.id) }}
      onPointerOut={() => setHover(null)}>
      <meshStandardMaterial map={tex} roughness={0.8} />
    </mesh>
  )
}

function Ceiling({ room, level, above }: { room: Room; level: Level; above?: Level }) {
  const r = useRoomProps(room)
  const geo = useMemo(() => ceilingGeometry(room, above), [room, above])
  if (!r.ceiling) return null
  return (
    <mesh geometry={geo} position={[0, level.elevation + level.height, 0]}>
      <meshStandardMaterial color="#f7f6f2" roughness={1} side={THREE.DoubleSide} />
    </mesh>
  )
}

function Railing({ edges, y }: { edges: [Vec2, Vec2][]; y: number }) {
  const mat = useMemo(() => new THREE.MeshStandardMaterial({ color: '#2b2f36', metalness: 0.6, roughness: 0.4 }), [])
  return (
    <>
      {edges.map(([a, b], i) => {
        const L = Math.hypot(b[0] - a[0], b[1] - a[1])
        const rot = -Math.atan2(b[1] - a[1], b[0] - a[0])
        const c: [number, number, number] = [(a[0] + b[0]) / 2, y, (a[1] + b[1]) / 2]
        const posts = Math.max(2, Math.round(L / 1.2))
        return (
          <group key={i} position={c} rotation={[0, rot, 0]}>
            <mesh position={[0, 1.0, 0]} material={mat}><boxGeometry args={[L, 0.04, 0.04]} /></mesh>
            <mesh position={[0, 0.5, 0]} material={mat}><boxGeometry args={[L, 0.02, 0.02]} /></mesh>
            {Array.from({ length: posts + 1 }, (_, k) => (
              <mesh key={k} position={[-L / 2 + (L * k) / posts, 0.5, 0]} material={mat}><boxGeometry args={[0.03, 1.0, 0.03]} /></mesh>
            ))}
          </group>
        )
      })}
    </>
  )
}

function LevelView({ level, above, plan, current, showCeil }: { level: Level; above?: Level; plan: HousePlan; current: boolean; showCeil: boolean }) {
  const mode = useStore((s) => s.mode)
  const placing = useStore((s) => s.placing)
  const tool = useStore((s) => s.tool)
  const addItem = useStore((s) => s.addItem)
  const select = useStore((s) => s.select)
  const setMeasure = useStore((s) => s.setMeasure)
  const setLevel = useStore((s) => s.setLevel)
  const stairMat = useMemo(() => new THREE.MeshStandardMaterial({ map: floorTexture('tile'), roughness: 0.8 }), [])

  const onPick = (e: ThreeEvent<PointerEvent>, _room: Room) => {
    if (mode === 'tour') return
    e.stopPropagation()
    if (e.button !== 0) return
    const p = e.point
    if (tool === 'measure') { setMeasure([p.x, p.y, p.z]); return }
    if (placing) {
      if (level.id !== useStore.getState().levelId) setLevel(level.id)
      addItem(placing, [p.x, level.elevation, p.z])
      if (!e.shiftKey) useStore.setState({ placing: null })
      return
    }
    select(null)
  }

  return (
    <group>
      <Walls level={level} plan={plan} />
      {level.walls.flatMap((w) => placeOpenings(w, level.openings, level.elevation).map((pl) => (
        <OpeningMesh key={pl.opening.id} o={pl.opening} center={pl.center} rotY={pl.rotY} thickness={pl.thickness} />
      )))}
      {level.rooms.map((r) => <Floor key={r.id} room={r} level={level} onPick={onPick} />)}
      {showCeil && level.rooms.map((r) => <Ceiling key={r.id} room={r} level={level} above={above} />)}
      {(level.stairs ?? []).flatMap((s) => stairBoxes(s).map((b, i) => <BoxMesh key={`${s.id}${i}`} b={b} material={stairMat} />))}
      {level.rooms.filter((r) => r.type === 'outdoor').map((r) => (
        <Railing key={r.id} edges={railingEdges(r, plan)} y={level.elevation} />
      ))}
      {mode !== 'tour' && current && level.rooms.map((r) => <RoomLabel key={r.id} room={r} level={level} />)}
    </group>
  )
}

function RoomLabel({ room, level }: { room: Room; level: Level }) {
  const r = useRoomProps(room)
  const hover = useStore((s) => s.hoverRoomId === room.id)
  const c = centroid(room.polygon)
  return (
    <Html position={[c[0], level.elevation + 0.05, c[1]]} center zIndexRange={[5, 0]} style={{ pointerEvents: 'none' }}>
      <div style={{ padding: '2px 6px', borderRadius: 6, background: hover ? 'rgba(245,185,66,0.9)' : 'rgba(15,17,21,0.7)', color: hover ? '#111' : '#eee', fontSize: 11, whiteSpace: 'nowrap', fontWeight: 600 }}>{r.name}</div>
    </Html>
  )
}

export function House() {
  const plan = useStore((s) => s.plan)
  const levelId = useStore((s) => s.levelId)
  const mode = useStore((s) => s.mode)
  const showCeilings = useStore((s) => s.showCeilings)
  const showRoof = useStore((s) => s.showRoof)
  const showExterior = useStore((s) => s.showExterior)
  const roofGeo = useMemo(() => (plan ? roofGeometry(plan) : null), [plan])
  const groundGeo = useMemo(() => (plan ? groundGeometry(plan) : null), [plan])
  const roofMat = useMemo(() => materials.roof(), [])
  const groundMat = useMemo(() => materials.ground(), [])
  const driveMat = useMemo(() => materials.driveway(), [])
  if (!plan) return null
  const dollhouse = mode !== 'tour'
  const curIdx = plan.levels.findIndex((l) => l.id === levelId)
  const roofVisible = showRoof && (!dollhouse || curIdx === plan.levels.length - 1) && !(dollhouse)
  const dw = plan.site.driveway
  const dxs = dw.map((p) => p[0]), dys = dw.map((p) => p[1])
  return (
    <group>
      {plan.levels.map((l, i) => {
        if (dollhouse && i > curIdx) return null
        const isTop = i === plan.levels.length - 1
        const showCeil = showCeilings && (!dollhouse || i < curIdx) && (!isTop || !dollhouse || true)
        return <LevelView key={l.id} level={l} above={plan.levels[i + 1]} plan={plan} current={i === curIdx} showCeil={dollhouse ? i < curIdx : showCeil} />
      })}
      {roofVisible && roofGeo && <mesh geometry={roofGeo} material={roofMat} castShadow />}
      {roofVisible && plan.roof.chimneys?.map((c, i) => (
        <mesh key={i} position={[c[0], plan.roof.eave + (plan.footprint.depth / 2 + plan.roof.overhang) * plan.roof.pitch + 0.4, c[1]]}>
          <boxGeometry args={[0.6, 1.2, 0.5]} /><meshStandardMaterial color="#8a6a58" roughness={1} />
        </mesh>
      ))}
      {showExterior && groundGeo && (
        <>
          <mesh geometry={groundGeo} material={groundMat} position={[0, plan.site.groundZ, 0]} receiveShadow />
          <mesh material={driveMat} position={[(Math.min(...dxs) + Math.max(...dxs)) / 2, plan.site.drivewayZ, (Math.min(...dys) + Math.max(...dys)) / 2]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
            <planeGeometry args={[Math.max(...dxs) - Math.min(...dxs), Math.max(...dys) - Math.min(...dys)]} />
          </mesh>
          {/* retaining wall between garden and driveway */}
          <mesh position={[Math.min(...dxs), (plan.site.groundZ + plan.site.drivewayZ) / 2, (Math.min(...dys) + Math.max(...dys)) / 2]}>
            <boxGeometry args={[0.2, plan.site.groundZ - plan.site.drivewayZ, Math.max(...dys) - Math.min(...dys)]} /><meshStandardMaterial color="#d9d5cd" />
          </mesh>
          {/* foundation skirt under the ground floor (visible from the driveway) */}
          <mesh position={[plan.footprint.width / 2, plan.levels[0].elevation - 0.3, plan.footprint.depth / 2]}>
            <boxGeometry args={[plan.footprint.width, 0.6, plan.footprint.depth]} /><meshStandardMaterial color="#c9c5bd" />
          </mesh>
        </>
      )}
    </group>
  )
}
