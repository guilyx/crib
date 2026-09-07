import { Suspense, useMemo } from 'react'
import * as THREE from 'three'
import { Canvas, useThree } from '@react-three/fiber'
import { Html, Line, Sky } from '@react-three/drei'
import { useStore } from '../store/useStore'
import { House } from './House'
import { Furniture } from './Furniture'
import { Splats } from './Splat'
import { FirstPersonControls, OrbitView } from './Controls'
import { DemoRig } from './DemoRig'

function Lights() {
  const sun = useStore((s) => s.sun)
  const plan = useStore((s) => s.plan)
  const ang = sun * Math.PI
  const dir = useMemo(() => new THREE.Vector3(Math.cos(ang) * 30, Math.max(2, Math.sin(ang) * 40), 25), [ang])
  const cx = plan ? plan.footprint.width / 2 : 0, cz = plan ? plan.footprint.depth / 2 : 0
  const day = Math.max(0.15, Math.sin(ang))
  return (
    <>
      <hemisphereLight args={['#dfe9ff', '#a09a90', 0.6 * day + 0.3]} />
      <directionalLight position={[cx + dir.x, dir.y, cz + dir.z]} intensity={1.6 * day} castShadow
        shadow-mapSize={[2048, 2048]} shadow-bias={-0.0004}>
        <orthographicCamera attach="shadow-camera" args={[-14, 14, 14, -14, 1, 90]} />
      </directionalLight>
      {/* warm interior fill so rooms are never pitch black when the ceiling is on */}
      <ambientLight intensity={0.6} color="#fff2df" />
      <Sky sunPosition={[dir.x, dir.y, dir.z]} turbidity={6} rayleigh={1.2} />
    </>
  )
}

function Measure() {
  const m = useStore((s) => s.measure)
  if (!m.a) return null
  const pts: [number, number, number][] = [m.a, m.b ?? m.a]
  const d = m.b ? Math.hypot(m.b[0] - m.a[0], m.b[1] - m.a[1], m.b[2] - m.a[2]) : 0
  const mid: [number, number, number] = [(pts[0][0] + pts[1][0]) / 2, (pts[0][1] + pts[1][1]) / 2 + 0.1, (pts[0][2] + pts[1][2]) / 2]
  return (
    <group>
      <mesh position={m.a}><sphereGeometry args={[0.04]} /><meshBasicMaterial color="#4fb3ff" /></mesh>
      {m.b && <mesh position={m.b}><sphereGeometry args={[0.04]} /><meshBasicMaterial color="#4fb3ff" /></mesh>}
      {m.b && <Line points={pts} color="#4fb3ff" lineWidth={2} />}
      {m.b && <Html position={mid} center style={{ pointerEvents: 'none' }}><div style={{ background: '#4fb3ff', color: '#111', padding: '2px 6px', borderRadius: 6, fontSize: 12, fontWeight: 700, whiteSpace: 'nowrap' }}>{d.toFixed(2)} m</div></Html>}
    </group>
  )
}

/** exposes the R3F scene/camera on window for headless debugging (?debug) */
function DebugExpose() {
  const three = useThree()
  ;(window as unknown as { __cribR3F?: unknown }).__cribR3F = three
  return null
}

export function Scene() {
  const mode = useStore((s) => s.mode)
  const demo = useStore((s) => s.demo)
  const showModel = useStore((s) => s.showModel)
  const isTouch = 'ontouchstart' in window
  return (
    <Canvas shadows={!isTouch} dpr={isTouch ? [1, 1.5] : [1, 2]} camera={{ fov: 70, near: 0.05, far: 300, position: [20, 16, 24] }}
      gl={{ antialias: true, powerPreference: 'high-performance' }}
      onPointerMissed={() => { const st = useStore.getState(); if (mode !== 'tour' && !st.selectedId?.startsWith('scene:')) st.select(null) }}>
      <color attach="background" args={['#0f1115']} />
      <DebugExpose />
      <Lights />
      <Suspense fallback={null}>
        {showModel && <House />}
        <Furniture />
        <Splats />
        <Measure />
      </Suspense>
      {demo ? <DemoRig /> : mode === 'tour' ? <FirstPersonControls /> : <OrbitView />}
    </Canvas>
  )
}
