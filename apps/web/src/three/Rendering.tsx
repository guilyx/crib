import { useEffect, useMemo } from 'react'
import * as THREE from 'three'
import { useFrame, useThree } from '@react-three/fiber'
import { Sky } from '@react-three/drei'
import { EffectComposer, SSAO, Bloom, SMAA, ToneMapping } from '@react-three/postprocessing'
import { BlendFunction, ToneMappingMode } from 'postprocessing'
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
function IBL() {
  const gl = useThree((s) => s.gl)
  const scene = useThree((s) => s.scene)
  const sun = useStore((s) => s.sun)
  const rendering = useStore((s) => s.renderMode)
  useEffect(() => {
    if (rendering) return  // the tracer installs its own, unfiltered environment
    // the sun is the directional light below; the map carries sky and ground bounce only
    const sky = skyEnvironment(sunDirection(sun), { size: 256, sunDisc: false, normalize: true, neutralize: 0.62 })
    const pmrem = new THREE.PMREMGenerator(gl)
    const env = pmrem.fromEquirectangular(sky)
    scene.environment = env.texture
    scene.environmentIntensity = 0.22 + 0.5 * Math.max(0, Math.sin(sun * Math.PI))
    return () => {
      env.dispose()
      pmrem.dispose()
      sky.dispose()
      scene.environment = null
    }
  }, [gl, scene, sun, rendering])
  return null
}

/** Sun + sky, with the shadow camera fitted to the house so the shadow map is not wasted on empty ground. */
function Sun() {
  const sun = useStore((s) => s.sun)
  // the path tracer works in the sky model's radiance units, where the sun is far brighter than a
  // raster key light
  const rendering = useStore((s) => s.renderMode)
  const plan = useStore((s) => s.plan)
  const quality = useStore((s) => s.quality)
  const ang = sun * Math.PI
  const day = Math.max(0, Math.sin(ang))
  const dir = useMemo(() => new THREE.Vector3(Math.cos(ang) * 30, Math.max(3, Math.sin(ang) * 42), 25), [ang])
  const cx = plan ? plan.footprint.width / 2 : 0
  const cz = plan ? plan.footprint.depth / 2 : 0
  const span = plan ? Math.max(plan.footprint.width, plan.footprint.depth) * 0.9 + 6 : 20
  const res = quality === 'high' ? 4096 : 2048
  return (
    <>
      <directionalLight
        position={[cx + dir.x, dir.y, cz + dir.z]} target-position={[cx, 0, cz]}
        intensity={(rendering ? 7.5 : 1.5) * (0.12 + 0.88 * day)} color={day > 0.35 ? '#fff6e8' : '#ffd9b0'}
        castShadow shadow-mapSize={[res, res]} shadow-bias={-0.0002} shadow-normalBias={0.035}>
        <orthographicCamera attach="shadow-camera" args={[-span, span, span, -span, 1, 140]} />
      </directionalLight>
      {/* sky fill: cool from above, warm bounce from the ground */}
      <hemisphereLight args={['#cfe0ff', '#b9a894', 0.12 + 0.18 * day]} />
      <Sky sunPosition={[dir.x, dir.y, dir.z]} turbidity={5} rayleigh={1.1} mieCoefficient={0.006} />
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
  const sun = useStore((s) => s.sun)
  useEffect(() => { RectAreaLightUniformsLib.init() }, [])
  const lights = useMemo(() => {
    if (!eff) return []
    const out: { pos: [number, number, number]; rotY: number; w: number; h: number }[] = []
    for (const w of eff.walls) {
      for (const pl of placeOpenings(w, eff.openings, level.elevation)) {
        const o = pl.opening
        if (o.type !== 'window' && o.type !== 'french' && o.type !== 'glassblock') continue
        out.push({ pos: pl.center, rotY: pl.rotY, w: o.width * 0.95, h: o.height * 0.95 })
      }
    }
    return out.slice(0, quality === 'high' ? 14 : 8)
  }, [eff, level, quality])
  const day = Math.max(0.08, Math.sin(sun * Math.PI))
  return (
    <>
      {lights.map((l, i) => (
        <group key={i} position={l.pos} rotation={[0, l.rotY, 0]}>
          <rectAreaLight args={['#eaf2ff', 2.2 * day, l.w, l.h]} rotation={[0, Math.PI, 0]} />
          <rectAreaLight args={['#eaf2ff', 2.2 * day, l.w, l.h]} />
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
    gl.shadowMap.needsUpdate = true
  }, [gl, quality])
  useEffect(() => { gl.toneMappingExposure = exposure }, [gl, exposure])
  return null
}

/**
 * Post stack: ambient occlusion grounds furniture in its room, a restrained bloom lets bright
 * windows blow out the way a camera does, then ACES tone mapping and SMAA.
 *
 * The composer sets the renderer's own tone mapping to none while it is mounted (it renders into
 * float targets), so tone mapping must be an effect here. Without it the editor showed raw HDR:
 * a clipped white sky and an exposure control that did nothing. The effect reads the renderer's
 * toneMappingExposure, so exposure still lives on the renderer.
 */
export function Post() {
  const quality = useStore((s) => s.quality)
  // The splat renderer draws with its own passes; running SSAO over it produces speckle, so
  // ambient occlusion is skipped whenever a splat is on screen.
  const splatsOn = useStore((s) => s.showSplats && s.scenes.some((sc) => sc.url))
  // the composer builds its passes once, so a change of configuration has to remount it
  if (quality === 'fast' || splatsOn) {
    return (
      <EffectComposer key="plain" enableNormalPass={false}>
        <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
        <SMAA />
      </EffectComposer>
    )
  }
  return (
    <EffectComposer key={`ao-${quality}`} enableNormalPass multisampling={quality === 'high' ? 4 : 0}>
      <SSAO blendFunction={BlendFunction.MULTIPLY} samples={quality === 'high' ? 32 : 16} rings={7}
        distanceThreshold={0.97} distanceFalloff={0.03} rangeThreshold={0.5} rangeFalloff={0.1}
        luminanceInfluence={0.7} radius={0.22} intensity={1.6} bias={0.035}
        worldDistanceThreshold={20} worldDistanceFalloff={5}
        worldProximityThreshold={0.5} worldProximityFalloff={0.1} />
      <Bloom intensity={0.25} luminanceThreshold={0.9} luminanceSmoothing={0.3} mipmapBlur />
      <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
      <SMAA />
    </EffectComposer>
  )
}

/** Nudges the exposure toward a target when the sun moves, so day/night stays readable. */
export function AutoExposure() {
  const sun = useStore((s) => s.sun)
  const auto = useStore((s) => s.autoExposure)
  const rendering = useStore((s) => s.renderMode)
  useFrame((_, dt) => {
    if (!auto || rendering) return
    const target = 0.95 - 0.25 * Math.max(0, Math.sin(sun * Math.PI))
    const cur = useStore.getState().exposure
    if (Math.abs(cur - target) > 0.005) useStore.setState({ exposure: cur + (target - cur) * Math.min(1, dt * 2) })
  })
  return null
}

export function Rendering() {
  return (
    <>
      <RendererSetup />
      <IBL />
      <Sun />
      <WindowLights />
      <AutoExposure />
    </>
  )
}
