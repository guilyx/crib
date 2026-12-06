import { lazy, Suspense, useEffect } from 'react'
import * as THREE from 'three'
import { Canvas, useThree } from '@react-three/fiber'
import { Html, Line } from '@react-three/drei'
import { useStore } from '../store/useStore'
import { House } from './House'
import { CatalogDrop, Furniture } from './Furniture'
import { Fixtures } from './Fixtures'
import { FirstPersonControls, OrbitView } from './Controls'
import { Rendering } from './Rendering'

// Loaded on first use: the path tracer, the splat renderer and the demo rig are most of the
// bundle and most sessions never touch them.
const PathTrace = lazy(() => import('./PathTrace').then((m) => ({ default: m.PathTrace })))
const Splats = lazy(() => import('./Splat').then((m) => ({ default: m.Splats })))
const DemoRig = lazy(() => import('./DemoRig').then((m) => ({ default: m.DemoRig })))
const Post = lazy(() => import('./Post').then((m) => ({ default: m.Post })))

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

/** Keeps a handle on the live scene for exporters, screenshots and headless tests. */
export const sceneRef: { scene: THREE.Scene | null; camera: THREE.Camera | null; capture: ((type: string, quality?: number) => string) | null } = { scene: null, camera: null, capture: null }
function DebugExpose() {
  const three = useThree()
  sceneRef.scene = three.scene
  sceneRef.camera = three.camera
  // the canvas is cleared once shown: draw a frame and read it in the same breath, effects included
  sceneRef.capture = (type, quality) => { three.advance(performance.now()); return three.gl.domElement.toDataURL(type, quality) }
  // a plan-mode export must not pick up the 3D view left over from before
  useEffect(() => () => { sceneRef.scene = sceneRef.camera = null; sceneRef.capture = null }, [])
  ;(window as unknown as { __cribR3F?: unknown }).__cribR3F = three
  return null
}

export function Scene() {
  const mode = useStore((s) => s.mode)
  const demo = useStore((s) => s.demo)
  const showModel = useStore((s) => s.showModel)
  const render = useStore((s) => s.renderMode)
  const splats = useStore((s) => s.showSplats && s.scenes.some((sc) => sc.url))
  const isTouch = 'ontouchstart' in window
  return (
    <Canvas shadows={!isTouch} dpr={isTouch ? [1, 1.5] : [1, 2]} camera={{ fov: 70, near: 0.05, far: 300, position: [20, 16, 24] }}
      gl={{ antialias: false, powerPreference: 'high-performance' }}
      onPointerMissed={() => { const st = useStore.getState(); if (mode !== 'tour' && !st.selectedId?.startsWith('scene:')) st.select(null) }}>
      <color attach="background" args={['#0f1115']} />
      <DebugExpose />
      <Rendering />
      <Suspense fallback={null}>
        {showModel && <House />}
        <Fixtures />
        <Furniture />
        <CatalogDrop />
        {splats && <Splats />}
        <Measure />
      </Suspense>
      {demo ? <Suspense fallback={null}><DemoRig /></Suspense> : mode === 'tour' ? <FirstPersonControls /> : <OrbitView />}
      {/* mounted only while rendering: unmounting restores the scene exactly like switching off */}
      {render && <Suspense fallback={null}><PathTrace /></Suspense>}
      {!render && <Suspense fallback={null}><Post /></Suspense>}
    </Canvas>
  )
}
