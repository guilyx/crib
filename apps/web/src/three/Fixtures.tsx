import { memo, useMemo } from 'react'
import * as THREE from 'three'
import { useStore, centroid } from '../store/useStore'
import type { Level } from '../lib/types'
import { useSun } from './Rendering'

/**
 * A ceiling light per room.
 *
 * Daylight alone leaves the back of a room dark — real interior photographs almost always have the
 * lights on. The fixture is emissive geometry rather than a point light so the path tracer lights
 * the room from the shade itself (soft, with a visible source), and a matching point light keeps
 * the real-time view consistent.
 */
type LightProps = { pos: [number, number, number]; on: boolean; warm: string; power: number }
const sameLight = (a: LightProps, b: LightProps) => a.on === b.on && a.warm === b.warm && a.power === b.power &&
  a.pos[0] === b.pos[0] && a.pos[1] === b.pos[1] && a.pos[2] === b.pos[2]

const RoomLight = memo(function RoomLight({ pos, on, warm, power }: LightProps) {
  const shade = useMemo(() => new THREE.MeshStandardMaterial({
    color: '#f7f3ea', roughness: 0.6, emissive: new THREE.Color(warm), emissiveIntensity: on ? power : 0,
  }), [on, warm, power])
  const stem = useMemo(() => new THREE.MeshStandardMaterial({ color: '#2b2b2b', roughness: 0.5, metalness: 0.6 }), [])
  return (
    <group position={pos}>
      <mesh position={[0, 0.1, 0]} material={stem}><cylinderGeometry args={[0.012, 0.012, 0.2, 8]} /></mesh>
      <mesh material={shade}><sphereGeometry args={[0.17, 24, 16]} /></mesh>
      {on && <pointLight color={warm} intensity={power * 0.35} distance={9} decay={2} castShadow={false} />}
    </group>
  )
}, sameLight)

export function Fixtures() {
  const plan = useStore((s) => s.plan)
  const levelId = useStore((s) => s.levelId)
  const mode = useStore((s) => s.mode)
  const showModel = useStore((s) => s.showModel)
  const lights = useStore((s) => s.lights)
  const { day } = useSun()
  const roomOverrides = useStore((s) => s.design.rooms)
  if (!plan || !showModel) return null

  const on = lights === 'on' || (lights === 'auto' && day < 0.35)
  const curIdx = plan.levels.findIndex((l) => l.id === levelId)
  const visible: Level[] = plan.levels.filter((_, i) => (mode === 'tour' ? true : i <= curIdx))
  return (
    <>
      {visible.flatMap((level) =>
        level.rooms
          .filter((r) => r.type !== 'outdoor' && (roomOverrides[r.id]?.ceiling ?? r.ceiling))
          .map((r) => {
            const c = centroid(r.polygon)
            const bulb = roomOverrides[r.id]?.light
            if (bulb?.power === 0) return null
            // a bigger room gets a brighter fitting, the way a real one would
            const area = Math.abs(r.polygon.reduce((s, _, i, q) => {
              const [x1, y1] = q[i], [x2, y2] = q[(i + 1) % q.length]
              return s + (x1 * y2 - x2 * y1)
            }, 0) / 2)
            return (
              <RoomLight key={`${level.id}:${r.id}`} on={on && bulb?.on !== false || bulb?.on === true} warm={bulb?.color ?? '#ffd9a8'}
                power={THREE.MathUtils.clamp(4 + area * 0.7, 4, 16) * (bulb?.power ?? 1)}
                pos={[c[0], level.elevation + level.height - 0.22, c[1]]} />
            )
          }),
      )}
    </>
  )
}
