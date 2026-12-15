import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import * as THREE from 'three'
import { Html } from '@react-three/drei'
import { useStore, centroid } from '../store/useStore'
import type { Level, Opening, Room, HousePlan, Vec2 } from '../lib/types'
import { placeOpenings, pointInPoly, polyArea, railingEdges, stairBoxes, wallPieces, type Box } from '../lib/geometry'
import { ceilingGeometry, floorGeometry, groundGeometry, roofGeometry } from './meshes'
import { batchBoxes, boxGeometry, idAtFace, mergeAll, type BoxSpec } from '../lib/merge'
import { ceilingMaterial, floorMaterial, floorTexture, materials, skirtingMaterial, wallMaterial } from '../lib/materials'
import { effectiveLevel, projectOnWall } from '../lib/structure'
import { invalidate, useFrame, type ThreeEvent } from '@react-three/fiber'

const EXT_COLOR = '#e6e2da'

/** last floor position under the cursor, used to rubber-band the wall being drawn */
const floorPointer = { x: 0, z: 0 }

/** Rubber-band preview for the wall tool: without it you are drawing blind. */
function WallDraft({ level }: { level: Level }) {
  const draft = useStore((s) => s.wallDraft)
  const tool = useStore((s) => s.tool)
  const ref = useRef<THREE.Mesh>(null)
  useFrame(() => {
    const m = ref.current
    if (!m || !draft) return
    const dx = floorPointer.x - draft[0], dz = floorPointer.z - draft[1]
    // same axis straightening as the click handler, so the preview matches what you get
    const ex = Math.abs(dx) > Math.abs(dz) * 4 ? floorPointer.x : Math.abs(dz) > Math.abs(dx) * 4 ? draft[0] : floorPointer.x
    const ez = Math.abs(dx) > Math.abs(dz) * 4 ? draft[1] : Math.abs(dz) > Math.abs(dx) * 4 ? floorPointer.z : floorPointer.z
    const len = Math.hypot(ex - draft[0], ez - draft[1])
    m.position.set((draft[0] + ex) / 2, level.elevation + level.height / 2, (draft[1] + ez) / 2)
    m.rotation.y = -Math.atan2(ez - draft[1], ex - draft[0])
    m.scale.set(Math.max(len, 0.01), 1, 1)
  })
  if (tool !== 'wall' || !draft) return null
  return (
    <mesh ref={ref}>
      <boxGeometry args={[1, level.height, 0.1]} />
      <meshBasicMaterial color="#4fb3ff" transparent opacity={0.35} depthWrite={false} />
    </mesh>
  )
}

function useRoomProps(room: Room) {
  const ov = useStore((s) => s.design.rooms[room.id])
  return { ...room, ...ov }
}

/** All the steps of a level's stairs as one mesh (they share one material). */
const Stairs = memo(function Stairs({ stairs, material }: { stairs: Level['stairs']; material: THREE.Material }) {
  const geo = useMemo(() => mergeAll((stairs ?? []).flatMap((s) => stairBoxes(s).map(boxGeometry))), [stairs])
  useEffect(() => () => geo?.dispose(), [geo])
  return geo ? <mesh geometry={geo} material={material} castShadow receiveShadow dispose={null} /> : null
})

/** Walls of one level, each piece split into two skins so each side takes its room's colour.
 *
 *  Skins that share a colour are merged into one mesh (and all skirting into another), which turns
 *  a few hundred draw calls per pass into one per colour. A click or hover still resolves to the
 *  wall it landed on through the hit triangle — that is what keeps "knock this wall through" a
 *  one-click operation. The selected / hovered wall is drawn again on top in the highlight colour.
 */
function Walls({ level, low }: { level: Level; low: Set<string> }) {
  const xray = useStore((s) => s.xray)
  const roomOverrides = useStore((s) => s.design.rooms)
  const selectedId = useStore((s) => s.selectedId)
  const mode = useStore((s) => s.mode)
  const tool = useStore((s) => s.tool)
  const select = useStore((s) => s.select)
  const addOpening = useStore((s) => s.addOpening)
  const placing = useStore((s) => s.placing)
  const [hover, setHover] = useState<string | null>(null)
  const eff = useStore((s) => (s.plan ? effectiveLevel(s.plan, s.design, level.id) : null))
  const skirt = useMemo(() => skirtingMaterial(), [])

  const { skins, skirting } = useMemo(() => {
    const skins: (Box & { id: string; color: string })[] = []
    const skirting: (Box & { id: string })[] = []
    if (!eff) return { skins, skirting }
    const roomAtPoint = (x: number, z: number) => level.rooms.find((r) => pointInPoly([x, z], r.polygon)) ?? null
    for (const w of eff.walls) {
      const H = w.height ?? level.height + (w.exterior ? level.slab : 0)
      const nx = -(w.to[1] - w.from[1]), nz = w.to[0] - w.from[0]
      const nl = Math.hypot(nx, nz) || 1
      const n: Vec2 = [nx / nl, nz / nl]
      for (const b of wallPieces(w, eff.openings, level.elevation, H)) {
        const onFloor = Math.abs(b.center[1] - b.size[1] / 2 - level.elevation) < 1e-3 && b.size[1] > 0.4
        for (const side of [-1, 1]) {
          const probe: Vec2 = [b.center[0] + n[0] * side * (w.thickness / 2 + 0.08), b.center[2] + n[1] * side * (w.thickness / 2 + 0.08)]
          const room = roomAtPoint(probe[0], probe[1])
          const color = room ? (roomOverrides[room.id]?.wallColor ?? room.wallColor) : EXT_COLOR
          const off = side * w.thickness / 4
          skins.push({
            id: w.id, color, rotY: b.rotY,
            center: [b.center[0] + n[0] * off, b.center[1], b.center[2] + n[1] * off],
            size: [b.size[0], b.size[1], w.thickness / 2],
          })
          // skirting board along the bottom of interior skins: a small thing that reads as a real room
          if (onFloor && room) skirting.push({
            id: w.id, rotY: b.rotY,
            center: [b.center[0] + n[0] * side * (w.thickness / 2 + 0.008), level.elevation + 0.05, b.center[2] + n[1] * side * (w.thickness / 2 + 0.008)],
            size: [b.size[0], 0.1, 0.016],
          })
        }
      }
    }
    return { skins, skirting }
  }, [eff, level, roomOverrides])

  // a lowered wall keeps a stub on the floor, so the room still reads and doorways show as gaps
  const shown = useMemo(() => (low.size ? skins.flatMap((b) => {
    if (!low.has(b.id)) return [b]
    if (Math.abs(b.center[1] - b.size[1] / 2 - level.elevation) > 1e-3) return [] // a lintel: gone
    return [{ ...b, center: [b.center[0], level.elevation + STUB / 2, b.center[2]] as Box['center'], size: [b.size[0], STUB, b.size[2]] as Box['size'] }]
  }) : skins), [skins, low, level.elevation])
  const batches = useMemo(() => batchBoxes(shown, (b) => b.color), [shown])
  const skirtGeo = useMemo(() => mergeAll(skirting.filter((b) => !low.has(b.id)).map(boxGeometry)), [skirting, low])
  // what is lowered for the eye still stands for the sun: the room keeps its real light
  const shadowGeo = useMemo(() => (low.size ? mergeAll(skins.filter((b) => low.has(b.id)).map(boxGeometry)) : null), [skins, low])
  useEffect(() => () => shadowGeo?.dispose(), [shadowGeo])
  useEffect(() => () => { for (const b of batches) b.geometry.dispose() }, [batches])
  useEffect(() => () => skirtGeo?.dispose(), [skirtGeo])

  const editable = mode === 'design'
  const onWallDown = (e: ThreeEvent<PointerEvent>, ids: string[]) => {
    const wallId = idAtFace(ids, e.faceIndex)
    if (!editable || e.button !== 0 || !wallId) return
    e.stopPropagation()
    if (tool === 'opening') {
      const w = eff?.walls.find((x) => x.id === wallId)
      if (w) addOpening(wallId, projectOnWall(w, e.point.x, e.point.z).offset, 'door')
      return
    }
    select(`wall:${wallId}`)
  }
  const onWallMove = (e: ThreeEvent<PointerEvent>, ids: string[]) => {
    e.stopPropagation()
    const wallId = idAtFace(ids, e.faceIndex)
    if (wallId !== hover) setHover(wallId)
  }

  const highlighted = selectedId?.startsWith('wall:') ? selectedId.slice(5) : editable && tool !== 'select' ? hover : null
  const highlight = useMemo(() => skins.filter((b) => b.id === highlighted), [skins, highlighted])

  return (
    <>
      {batches.map((b) => (
        <mesh key={b.key} name={`walls:${level.id}`} geometry={b.geometry} castShadow receiveShadow dispose={null}
          material={wallMaterial(b.key, { xray })}
          // while placing, let the click fall through to the floor behind the wall
          raycast={placing ? () => null : undefined}
          onPointerDown={(e) => onWallDown(e, b.ids)}
          onPointerMove={editable ? (e) => onWallMove(e, b.ids) : undefined}
          onPointerOut={editable ? () => setHover(null) : undefined} />
      ))}
      {skirtGeo && !xray && <mesh geometry={skirtGeo} material={skirt} castShadow receiveShadow dispose={null} />}
      {shadowGeo && <mesh geometry={shadowGeo} material={SHADOW_ONLY} castShadow raycast={() => null} userData={{ noPathTrace: true }} dispose={null} />}
      {highlight.map((b, i) => (
        <mesh key={i} position={b.center as [number, number, number]} rotation={[0, b.rotY, 0]} material={HIGHLIGHT}
          raycast={() => null} userData={{ noPathTrace: true }}>
          <boxGeometry args={b.size as [number, number, number]} />
        </mesh>
      ))}
    </>
  )
}

/** Height of what is left of a lowered wall. */
const STUB = 0.1
/** Casts a shadow and is otherwise not there. */
const SHADOW_ONLY = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, side: THREE.DoubleSide })

/**
 * Which walls are lowered, the way a building game shows a home: all of them, or the ones between
 * the camera and what it looks at, so the room in front is open and the walls behind it stand.
 */
function useLowered(level: Level, walls: Level['walls'], on: boolean): Set<string> {
  const view = useStore((s) => s.wallView)
  const [key, setKey] = useState('')
  useFrame(({ camera }) => {
    let next = ''
    if (on && view === 'down') next = '*'
    else if (on && view === 'cut') {
      const e = camera.matrixWorld.elements
      const fx = -e[8], fy = -e[9], fz = -e[10] // where the camera looks
      const g = Math.hypot(fx, fz)
      // from straight above every wall is already out of the way
      if (fy < -0.05 && g > 0.25) {
        const t = (level.elevation - camera.position.y) / fy
        const px = camera.position.x + fx * t, pz = camera.position.z + fz * t
        next = walls.filter((w) => (((w.from[0] + w.to[0]) / 2 - px) * fx + ((w.from[1] + w.to[1]) / 2 - pz) * fz) / g < -0.4).map((w) => w.id).join(',')
      }
    }
    if (next !== key) setKey(next)
  })
  return useMemo(() => new Set(key === '*' ? walls.map((w) => w.id) : key ? key.split(',') : []), [key, walls])
}

/** Drawn over the merged walls (polygon offset wins the depth test against the coplanar skin). */
const HIGHLIGHT = new THREE.MeshStandardMaterial({
  color: '#f5b942', roughness: 0.7, emissive: '#3a2a05', polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
})

const FRAME_HIGHLIGHT = new THREE.MeshStandardMaterial({ color: '#f5b942', emissive: '#3a2a05', roughness: 0.6 })

type OpeningProps = { o: Opening; center: [number, number, number]; rotY: number; thickness: number }
const sameOpening = (a: OpeningProps, b: OpeningProps) => a.o === b.o && a.rotY === b.rotY && a.thickness === b.thickness &&
  a.center[0] === b.center[0] && a.center[1] === b.center[1] && a.center[2] === b.center[2]

const OpeningMesh = memo(function OpeningMesh({ o, center, rotY, thickness }: OpeningProps) {
  const selected = useStore((s) => s.selectedId === `opening:${o.id}`)
  const mode = useStore((s) => s.mode)
  const select = useStore((s) => s.select)
  const frame = selected ? FRAME_HIGHLIGHT : materials.frame(o.exterior ? '#f4f4f4' : '#d7d3cc')
  const glass = materials.glass()
  const f = 0.06
  const w = o.width, h = o.height, d = thickness + 0.02
  const glazed = o.type === 'window' || o.type === 'french' || !!o.glazed
  // jambs, head, sill and mullion are one mesh: one draw call per opening instead of five
  const frameGeo = useMemo(() => mergeAll([
    { center: [-w / 2 + f / 2, 0, 0], size: [f, h, d] },
    { center: [w / 2 - f / 2, 0, 0], size: [f, h, d] },
    { center: [0, h / 2 - f / 2, 0], size: [w, f, d] },
    ...(o.sill > 0 ? [{ center: [0, -h / 2 + f / 2, 0], size: [w, f, d + 0.06] } as const] : []),
    ...(glazed && w > 1 ? [{ center: [0, 0, 0], size: [0.04, h - 2 * f, 0.04] } as const] : []),
  ].map((b) => boxGeometry(b as BoxSpec)))!, [w, h, d, o.sill > 0, glazed])
  useEffect(() => () => frameGeo.dispose(), [frameGeo])
  return (
    <group position={center} rotation={[0, rotY, 0]}
      onPointerDown={mode === 'design' ? (e) => { if (e.button === 0) { e.stopPropagation(); select(`opening:${o.id}`) } } : undefined}>
      <mesh geometry={frameGeo} material={frame} dispose={null} />
      {glazed && <mesh material={glass} userData={{ noPathTrace: true }}><planeGeometry args={[w - 2 * f, h - 2 * f]} /></mesh>}
      {o.type === 'glassblock' && (
        <mesh userData={{ noPathTrace: true }}><boxGeometry args={[w - 2 * f, h - 2 * f, thickness]} /><meshPhysicalMaterial color="#eaf4ff" roughness={0.45} transmission={0.85} thickness={thickness} ior={1.5} /></mesh>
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
}, sameOpening)

type Pick = (e: ThreeEvent<PointerEvent>, room: Room) => void
const Floor = memo(function Floor({ room, elevation, holes, onPick }: { room: Room; elevation: number; holes: Level['floorHoles']; onPick: Pick }) {
  const r = useRoomProps(room)
  // depends on the outline and the holes only: moving a wall elsewhere on the level leaves it be
  const geo = useMemo(() => floorGeometry(room, { floorHoles: holes } as Level), [room, holes])
  useEffect(() => () => geo.dispose(), [geo])
  const mat = useMemo(() => floorMaterial(r.floor), [r.floor])
  const setHover = useStore((s) => s.setHoverRoom)
  return (
    <mesh name={`floor:${room.id}`} geometry={geo} position={[0, elevation + 0.001, 0]} receiveShadow material={mat} dispose={null}
      onPointerDown={(e) => onPick(e, room)}
      onPointerOver={(e) => { e.stopPropagation(); setHover(room.id) }}
      onPointerMove={(e) => { floorPointer.x = e.point.x; floorPointer.z = e.point.z }}
      onPointerOut={() => setHover(null)} />
  )
})

const Ceiling = memo(function Ceiling({ room, y, holesAbove }: { room: Room; y: number; holesAbove: Level['floorHoles'] }) {
  const r = useRoomProps(room)
  const geo = useMemo(() => ceilingGeometry(room, { floorHoles: holesAbove } as Level), [room, holesAbove])
  useEffect(() => () => geo.dispose(), [geo])
  if (!r.ceiling) return null
  return <mesh name={`ceiling:${room.id}`} geometry={geo} position={[0, y, 0]} material={ceilingMaterial()} receiveShadow dispose={null} />
})

const CeilingShadow = memo(function CeilingShadow({ room, y }: { room: Room; y: number }) {
  const geo = useMemo(() => ceilingGeometry(room, {} as Level), [room])
  useEffect(() => () => geo.dispose(), [geo])
  return room.type === 'outdoor' ? null : <mesh geometry={geo} position={[0, y, 0]} material={SHADOW_ONLY} castShadow raycast={() => null} userData={{ noPathTrace: true }} dispose={null} />
})

const Railing = memo(function Railing({ room, footprint, y }: { room: Room; footprint: HousePlan['footprint']; y: number }) {
  const edges = useMemo(() => railingEdges(room, { footprint } as HousePlan), [room, footprint])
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
})

function LevelView({ level, above, plan, current, showCeil }: { level: Level; above?: Level; plan: HousePlan; current: boolean; showCeil: boolean }) {
  const mode = useStore((s) => s.mode)
  const rendering = useStore((s) => s.renderMode)
  const placing = useStore((s) => s.placing)
  const tool = useStore((s) => s.tool)
  const addItem = useStore((s) => s.addItem)
  const select = useStore((s) => s.select)
  const setMeasure = useStore((s) => s.setMeasure)
  const setLevel = useStore((s) => s.setLevel)
  const stairMat = useMemo(() => new THREE.MeshStandardMaterial({ map: floorTexture('tile'), roughness: 0.75, envMapIntensity: 1 }), [])
  const wallDraft = useStore((s) => s.wallDraft)
  const addWall = useStore((s) => s.addWall)
  const eff = useStore((s) => effectiveLevel(plan, s.design, level.id))
  const low = useLowered(level, eff.walls, mode !== 'tour' && current && !rendering)

  const onPickNow = (e: ThreeEvent<PointerEvent>) => {
    if (mode === 'tour') return
    e.stopPropagation()
    if (e.button !== 0) return
    const p = e.point
    if (tool === 'measure') { setMeasure([p.x, p.y, p.z]); return }
    if (tool === 'wall') {
      const snap = (v: number) => Math.round(v * 20) / 20 // 5 cm grid
      const pt: Vec2 = [snap(p.x), snap(p.z)]
      if (!wallDraft) { useStore.setState({ wallDraft: pt }); return }
      // straighten near-axis-aligned runs so hand-drawn partitions stay square
      const d: Vec2 = [pt[0] - wallDraft[0], pt[1] - wallDraft[1]]
      const end: Vec2 = Math.abs(d[0]) > Math.abs(d[1]) * 4 ? [pt[0], wallDraft[1]]
        : Math.abs(d[1]) > Math.abs(d[0]) * 4 ? [wallDraft[0], pt[1]] : pt
      if (Math.hypot(end[0] - wallDraft[0], end[1] - wallDraft[1]) > 0.15) addWall(wallDraft, end)
      useStore.setState({ wallDraft: e.shiftKey ? end : null })
      return
    }
    if (placing) {
      if (level.id !== useStore.getState().levelId) setLevel(level.id)
      addItem(placing, [p.x, level.elevation, p.z], 0, !e.altKey)
      if (!e.shiftKey) useStore.setState({ placing: null })
      return
    }
    select(null)
  }
  // floors are memoised: hand them a callback that never changes identity but always runs the
  // latest handler
  const pickRef = useRef(onPickNow)
  pickRef.current = onPickNow
  const onPick = useCallback<Pick>((e) => pickRef.current(e), [])

  return (
    <group>
      <Walls level={level} low={low} />
      {/* the top floor on screen has no ceiling to look through, but the sun still meets one */}
      {mode !== 'tour' && current && !rendering && level.rooms.map((r) => <CeilingShadow key={r.id} room={r} y={level.elevation + level.height} />)}
      {eff.walls.filter((w) => !low.has(w.id)).flatMap((w) => placeOpenings(w, eff.openings, level.elevation).map((pl) => (
        <OpeningMesh key={pl.opening.id} o={pl.opening} center={pl.center} rotY={pl.rotY} thickness={pl.thickness} />
      )))}
      {level.rooms.map((r) => <Floor key={r.id} room={r} elevation={level.elevation} holes={level.floorHoles} onPick={onPick} />)}
      {showCeil && level.rooms.map((r) => <Ceiling key={r.id} room={r} y={level.elevation + level.height} holesAbove={above?.floorHoles} />)}
      <Stairs stairs={level.stairs} material={stairMat} />
      {level.rooms.filter((r) => r.type === 'outdoor').map((r) => (
        <Railing key={r.id} room={r} footprint={plan.footprint} y={level.elevation} />
      ))}
      {current && <WallDraft level={level} />}
      {/* a render is a picture of the home: no editing labels over it */}
      {mode !== 'tour' && !rendering && current && level.rooms.map((r) => <RoomLabel key={r.id} room={r} elevation={level.elevation} />)}
    </group>
  )
}

const RoomLabel = memo(function RoomLabel({ room, elevation }: { room: Room; elevation: number }) {
  const r = useRoomProps(room)
  const hover = useStore((s) => s.hoverRoomId === room.id)
  const c = centroid(room.polygon)
  // data-* attributes feed LabelDeclutter: a hovered room always wins, then the bigger room
  return (
    <Html position={[c[0], elevation + 0.05, c[1]]} center zIndexRange={[5, 0]} style={{ pointerEvents: 'none' }}>
      <div data-room-label data-priority={hover ? 1e9 : Math.abs(polyArea(room.polygon))}
        style={{ padding: '2px 7px', borderRadius: 6, background: hover ? 'rgba(245,185,66,0.95)' : 'rgba(15,17,21,0.78)', border: hover ? 'none' : '1px solid rgba(232,234,240,0.12)',
          color: hover ? '#0F1115' : '#E8EAF0', fontSize: 11, whiteSpace: 'nowrap', fontWeight: 600, transition: 'opacity 150ms' }}>{r.name}</div>
    </Html>
  )
})

/** Hides room labels that would sit on top of a more important one (seen from far away, small rooms
 *  crowd together). Runs every few frames on the labels' screen boxes: cheap, and no React state. */
function LabelDeclutter() {
  const frame = useRef(0)
  useFrame(() => {
    if (++frame.current % 6) { invalidate(); return } // drawn on demand: make sure the pass after a change happens
    const els = [...document.querySelectorAll<HTMLElement>('[data-room-label]')]
    const boxes = els.map((el) => ({ el, r: el.getBoundingClientRect(), p: +(el.dataset.priority ?? 0) })).sort((a, b) => b.p - a.p)
    const kept: DOMRect[] = []
    const pad = 4
    for (const { el, r } of boxes) {
      const clash = kept.some((k) => r.left < k.right + pad && r.right > k.left - pad && r.top < k.bottom + pad && r.bottom > k.top - pad)
      el.style.opacity = clash ? '0' : '1'
      if (!clash) kept.push(r)
    }
  })
  return null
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
  const hasDriveway = dw.length >= 3 // a fresh project has a bare site until one is drawn
  const dxs = dw.map((p) => p[0]), dys = dw.map((p) => p[1])
  return (
    <group>
      {dollhouse && <LabelDeclutter />}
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
          {hasDriveway && <>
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
          </>}
        </>
      )}
    </group>
  )
}
