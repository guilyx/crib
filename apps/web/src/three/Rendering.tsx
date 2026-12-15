import { useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { useFrame, useThree } from '@react-three/fiber'
import { Sky, Stars } from '@react-three/drei'
import { daylight, sunVector } from '../lib/sun'
import { skyEnvironment, sunDirection } from '../lib/sky'
import { RectAreaLightUniformsLib } from 'three/examples/jsm/lights/RectAreaLightUniformsLib.js'
import { useStore } from '../store/useStore'
import type { Level } from '../lib/types'
import { effectiveLevel } from '../lib/structure'
import { placeOpenings } from '../lib/geometry'

/**
 * Image-based lighting from the same physical sky the path tracer uses, prefiltered for real-time
 * shading. Ambient light in a room is sky light: taking it from the actual sky means the editor
 * and the final render agree on colour, and the cool-from-above / warm-from-the-ground split that
 * makes surfaces read as real comes out for free.
 */
/** The sun right now: where it is, and how much day (0..1) is left in the sky. */
export function useSun() {
  const sun = useStore((s) => s.sun)
  const month = useStore((s) => s.month)
  const site = useStore((s) => s.design.site)
  return useMemo(() => ({ v: sunVector(sun, month, site), day: daylight(sun, month, site) }), [sun, month, site])
}

function IBL() {
  const gl = useThree((s) => s.gl)
  const scene = useThree((s) => s.scene)
  // the sky map is rebuilt every quarter of an hour of the day, not every frame of it
  const sun = useStore((s) => Math.round(s.sun * 96) / 96)
  const month = useStore((s) => s.month)
  const site = useStore((s) => s.design.site)
  const rendering = useStore((s) => s.renderMode)
  useEffect(() => {
    if (rendering) return  // the tracer installs its own, unfiltered environment
    // the sun is the directional light below; the map carries sky and ground bounce only
    const sky = skyEnvironment(sunDirection(sun, month, site), { size: 256, sunDisc: false, normalize: true, neutralize: 0.62 })
    const pmrem = new THREE.PMREMGenerator(gl)
    const env = pmrem.fromEquirectangular(sky)
    scene.environment = env.texture
    scene.environmentIntensity = 0.03 + 0.69 * daylight(sun, month, site)
    return () => {
      env.dispose()
      pmrem.dispose()
      sky.dispose()
      scene.environment = null
    }
  }, [gl, scene, sun, month, site, rendering])
  return null
}

/** Sun + sky, with the shadow camera fitted to the house so the shadow map is not wasted on empty ground. */
function Sun() {
  const { v, day } = useSun()
  const sunshine = useStore((s) => s.sunshine)
  // the path tracer works in the sky model's radiance units, where the sun is far brighter than a
  // raster key light
  const rendering = useStore((s) => s.renderMode)
  const plan = useStore((s) => s.plan)
  const quality = useStore((s) => s.quality)
  // below the horizon the light is off; it keeps a position so its shadow camera stays valid
  const up = THREE.MathUtils.smoothstep(v[1], 0, 0.12)
  const dir = useMemo(() => new THREE.Vector3(v[0], Math.max(0.05, v[1]), v[2]).normalize().multiplyScalar(60), [v])
  const cx = plan ? plan.footprint.width / 2 : 0
  const cz = plan ? plan.footprint.depth / 2 : 0
  const span = plan ? Math.max(plan.footprint.width, plan.footprint.depth) * 0.9 + 6 : 20
  const res = quality === 'high' ? 4096 : 2048
  return (
    <>
      <directionalLight
        position={[cx + dir.x, dir.y, cz + dir.z]} target-position={[cx, 0, cz]}
        intensity={(rendering ? 7.5 : 3.6) * up * sunshine} color={v[1] > 0.3 ? '#fff6e8' : '#ffcf9e'}
        castShadow shadow-mapSize={[res, res]} shadow-bias={-0.0002} shadow-normalBias={0.035}>
        <orthographicCamera attach="shadow-camera" args={[-span, span, span, -span, 1, 140]} />
      </directionalLight>
      {/* sky fill: cool from above, warm bounce from the ground */}
      <hemisphereLight args={['#cfe0ff', '#b9a894']} intensity={0.03 + (0.27 - 0.1 * sunshine) * day} />
      <Sky sunPosition={v} turbidity={5 + 12 * (1 - sunshine)} rayleigh={1.1} mieCoefficient={0.006} />
      {day < 0.2 && <Stars radius={120} depth={40} count={1500} factor={5} fade speed={0} />}
    </>
  )
}

/**
 * A soft area light just inside every window of the levels on screen. Real interiors are lit by
 * their windows; a single directional light cannot do that, and this is far cheaper than tracing.
 */
function WindowLight({ level }: { level: Level }) {
  const quality = useStore((s) => s.quality)
  const eff = useStore((s) => (s.plan ? effectiveLevel(s.plan, s.design, level.id) : null))
  const { day } = useSun()
  useEffect(() => { RectAreaLightUniformsLib.init() }, [])
  const lights = useMemo(() => {
    if (!eff) return []
    const out: { pos: [number, number, number]; rotY: number; w: number; h: number }[] = []
    const pts = level.rooms.flatMap((r) => r.polygon)
    const cx = pts.reduce((s, p) => s + p[0], 0) / (pts.length || 1), cz = pts.reduce((s, p) => s + p[1], 0) / (pts.length || 1)
    for (const w of eff.walls) {
      for (const pl of placeOpenings(w, eff.openings, level.elevation)) {
        const o = pl.opening
        if (o.type !== 'window' && o.type !== 'french' && o.type !== 'glassblock') continue
        // an area light shines one way: into the home, found as the side its rooms are on
        const inward = (cx - pl.center[0]) * Math.sin(pl.rotY) + (cz - pl.center[2]) * Math.cos(pl.rotY) > 0
        out.push({ pos: pl.center, rotY: pl.rotY + (inward ? Math.PI : 0), w: o.width * 0.95, h: o.height * 0.95 })
      }
    }
    return out.slice(0, quality === 'high' ? 14 : 8)
  }, [eff, level, quality])
  if (day < 0.02) return null
  return (
    <>
      {lights.map((l, i) => (
        <group key={i} position={l.pos} rotation={[0, l.rotY, 0]}>
          <rectAreaLight color="#eaf2ff" intensity={2.2 * day} width={l.w} height={l.h} />
        </group>
      ))}
    </>
  )
}

export function WindowLights() {
  const plan = useStore((s) => s.plan)
  const levelId = useStore((s) => s.levelId)
  const quality = useStore((s) => s.quality)
  const level = plan?.levels.find((l) => l.id === levelId)
  if (!level || quality === 'fast') return null
  return <WindowLight level={level} />
}

/** Tone mapping, exposure and shadow type live on the renderer itself. */
function RendererSetup() {
  const gl = useThree((s) => s.gl)
  const exposure = useStore((s) => s.exposure)
  const quality = useStore((s) => s.quality)
  useEffect(() => {
    gl.toneMapping = THREE.ACESFilmicToneMapping // owns exposure; effects then work on tone-mapped colour
    gl.shadowMap.type = quality === 'high' ? THREE.VSMShadowMap : THREE.PCFSoftShadowMap
    gl.shadowMap.autoUpdate = false
    gl.shadowMap.needsUpdate = true
    return () => { gl.shadowMap.autoUpdate = true }
  }, [gl, quality])
  useEffect(() => { gl.toneMappingExposure = exposure }, [gl, exposure])
  // The sun's shadow map does not depend on the camera, so a frame drawn only because the camera
  // moved (orbiting, walking) reuses it: that is every mesh drawn once less per frame.
  const last = useRef(new THREE.Matrix4())
  useFrame(({ camera }) => {
    if (camera.matrixWorld.equals(last.current)) gl.shadowMap.needsUpdate = true
    else last.current.copy(camera.matrixWorld)
  })
  return null
}


/** Nudges the exposure toward a target when the sun moves, so day/night stays readable. */
export function AutoExposure() {
  const { day } = useSun()
  const auto = useStore((s) => s.autoExposure)
  const rendering = useStore((s) => s.renderMode)
  useFrame((_, dt) => {
    if (!auto || rendering) return
    const target = 0.95 - 0.25 * day
    const cur = useStore.getState().exposure
    if (Math.abs(cur - target) > 0.005) useStore.setState({ exposure: cur + (target - cur) * Math.min(1, dt * 2) })
  })
  return null
}

/** Runs the day: a full turn of the clock in 48 seconds while `playing`. */
function PlayDay() {
  const playing = useStore((s) => s.playing)
  useFrame((_, dt) => {
    // each step changes the store, which asks for the next frame
    if (playing) useStore.setState((s) => ({ sun: (s.sun + Math.min(dt, 0.1) / 48) % 1 }))
  })
  return null
}

export function Rendering() {
  return (
    <>
      <PlayDay />
      <RendererSetup />
      <IBL />
      <Sun />
      <WindowLights />
      <AutoExposure />
    </>
  )
}
