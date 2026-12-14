import { lazy, Suspense, useEffect, useRef } from 'react'
import * as THREE from 'three'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { Html, Line } from '@react-three/drei'
import { sceneRef, useStore } from '../store/useStore'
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

function DebugExpose() {
  const three = useThree()
  sceneRef.scene = three.scene
  sceneRef.camera = three.camera
  sceneRef.gl = three.gl
  // the canvas is cleared once shown: draw a frame and read it in the same breath, effects included
  sceneRef.capture = (type, quality) => { three.advance(performance.now()); sceneRef.present?.(); return three.gl.domElement.toDataURL(type, quality) }
  // a plan-mode export must not pick up the 3D view left over from before
  useEffect(() => () => { sceneRef.scene = sceneRef.camera = null; sceneRef.gl = null; sceneRef.capture = null }, [])
  ;(window as unknown as { __cribR3F?: unknown }).__cribR3F = three
  return null
}

/**
 * The view is drawn on demand: an untouched scene costs no CPU or GPU at all, instead of a full
 * frame (shadows, ambient occlusion, bloom) sixty times a second. This wakes it for everything
 * React does not already announce: a store change, and input that moves the camera or a draft.
 */
function Wake() {
  const invalidate = useThree((s) => s.invalidate)
  useEffect(() => {
    const wake = () => invalidate()
    const move = (e: PointerEvent) => {
      const st = useStore.getState()
      if (e.buttons || document.pointerLockElement || st.tool !== 'select' || st.placing) invalidate()
    }
    const stop = useStore.subscribe(wake)
    const events = ['pointerdown', 'pointerup', 'wheel', 'keydown', 'keyup', 'touchstart', 'touchmove', 'touchend', 'resize'] as const
    for (const e of events) window.addEventListener(e, wake, { passive: true })
    window.addEventListener('pointermove', move, { passive: true })
    return () => {
      stop()
      for (const e of events) window.removeEventListener(e, wake)
      window.removeEventListener('pointermove', move)
    }
  }, [invalidate])
  return null
}

/**
 * Resolution follows the GPU. On an integrated GPU a frame costs in proportion to its pixels
 * (measured: 14 ms per megapixel, 52 ms for a 2560 px wide window), so while the view is moving it
 * is drawn with fewer of them, as few as it takes to stay smooth, and as soon as it rests one
 * frame is drawn at full sharpness. A fast GPU never leaves full resolution.
 */
function Resolution({ full }: { full: number }) {
  const setDpr = useThree((s) => s.setDpr)
  const invalidate = useThree((s) => s.invalidate)
  const st = useRef({ scale: 1, last: 0, ema: 16, streak: 0, low: false, changed: 0, noRaise: 0, timer: 0, cam: new THREE.Matrix4(), down: false })
  useEffect(() => { setDpr(full); st.current.low = false }, [full, setDpr])
  useEffect(() => {
    const s = st.current
    const down = () => { s.down = true }, up = () => { s.down = false }
    window.addEventListener('pointerdown', down); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up)
    return () => { clearTimeout(s.timer); window.removeEventListener('pointerdown', down); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up) }
  }, [])
  useFrame(({ camera }) => {
    const s = st.current, now = performance.now(), dt = now - s.last
    // motion is the camera moving or something being dragged; a frame drawn for any other reason
    // (a label settling, a panel toggled) keeps full sharpness
    // (with a tolerance: the tail of the orbit's damping still creeps by a millionth of a metre)
    const a = camera.matrixWorld.elements, b = s.cam.elements
    let d = 0
    for (let i = 0; i < 16; i++) d += Math.abs(a[i] - b[i])
    const moving = s.down || d > 1e-3
    s.cam.copy(camera.matrixWorld)
    if (!moving) return
    s.last = now
    clearTimeout(s.timer)
    s.timer = window.setTimeout(() => { s.streak = 0; if (s.low) { s.low = false; setDpr(full); invalidate() } }, 220)
    if (dt > 150) { s.streak = 0; return } // a lone frame, not motion
    if (++s.streak < 3) return             // the frames after a resize are not representative
    s.ema += (dt - s.ema) * 0.3
    if (now - s.changed > 350) {
      // a frame's cost follows its pixel count, which follows the square of the scale
      if (s.ema > 22 && s.scale > 0.45) { s.scale = Math.max(0.45, s.scale * Math.sqrt(15 / s.ema)); s.noRaise = now + 30000; s.changed = now; s.low = false }
      else if (s.ema < 17.5 && s.scale < 1 && now > s.noRaise && now - s.changed > 3000) { s.scale = Math.min(1, s.scale * 1.12); s.changed = now; s.low = false }
    }
    if (!s.low && s.scale < 1) { s.low = true; s.streak = 0; s.ema = 18; setDpr(full * s.scale) }
  })
  return null
}

export function Scene() {
  const mode = useStore((s) => s.mode)
  const demo = useStore((s) => s.demo)
  const showModel = useStore((s) => s.showModel)
  const render = useStore((s) => s.renderMode)
  const splats = useStore((s) => s.showSplats && s.scenes.some((sc) => sc.url))
  const quality = useStore((s) => s.quality)
  const isTouch = 'ontouchstart' in window
  // the scripted tour, the path tracer and splats animate by themselves; everything else waits for a change
  const live = demo || render || splats
  const full = Math.min(Math.max(window.devicePixelRatio, 1), isTouch || quality !== 'high' ? 1.5 : 2)
  return (
    <Canvas frameloop={live ? 'always' : 'demand'} shadows={!isTouch} dpr={full} camera={{ fov: 70, near: 0.05, far: 300, position: [20, 16, 24] }}
      gl={{ antialias: false, powerPreference: 'high-performance' }}
      onPointerMissed={() => { const st = useStore.getState(); if (mode !== 'tour' && !st.selectedId?.startsWith('scene:')) st.select(null) }}>
      <color attach="background" args={['#0f1115']} />
      <DebugExpose />
      <Wake />
      {!live && <Resolution full={full} />}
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
