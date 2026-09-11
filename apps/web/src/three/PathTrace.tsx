import { useEffect, useRef } from 'react'
import * as THREE from 'three'
import { useFrame, useThree } from '@react-three/fiber'
import { WebGLPathTracer, GradientEquirectTexture, DenoiseMaterial } from 'three-gpu-pathtracer'
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js'
import { useStore } from '../store/useStore'

/**
 * Progressive path-traced render of the current view.
 *
 * The real-time view is a raster approximation: direct light, an IBL probe and screen-space AO.
 * This mode traces the same scene properly — light bounces off the floor onto the ceiling, windows
 * act as the light source, glossy floors reflect the room — and converges over a few seconds on a
 * laptop GPU. It is the difference between "a plan in 3D" and "a photograph of a room that does
 * not exist yet".
 */
export function PathTrace() {
  const gl = useThree((s) => s.gl)
  const scene = useThree((s) => s.scene)
  const camera = useThree((s) => s.camera)
  const size = useThree((s) => s.size)
  const active = useStore((s) => s.renderMode)
  const targetSamples = useStore((s) => s.renderSamples)
  const tracer = useRef<WebGLPathTracer | null>(null)
  const ready = useRef(false)
  const metered = useRef(false)
  const denoiser = useRef<DenoiseMaterial | null>(null)
  const hidden = useRef<THREE.Object3D[]>([])
  const saved = useRef<{ env: THREE.Texture | null; bg: THREE.Color | THREE.Texture | null; intensity: number } | null>(null)

  // build / tear down
  useEffect(() => {
    if (!active) return
    let cancelled = false
    useStore.setState({ renderProgress: 0, renderBusy: true })

    // Anything that is not real geometry must leave the scene: the sky dome, splats, gizmos and
    // helpers are either unsupported materials or would be traced as solid objects.
    hidden.current = []
    scene.traverse((o) => {
      const skip = o.userData?.noPathTrace || o.type === 'Sky' ||
        (o as THREE.Mesh).isMesh && ((o as THREE.Mesh).material as THREE.Material)?.type === 'ShaderMaterial'
      if (skip && o.visible) { o.visible = false; hidden.current.push(o) }
    })

    // an outdoor sky as the light source, so windows read as windows
    const sun = useStore.getState().sun
    const day = Math.max(0.05, Math.sin(sun * Math.PI))
    const sky = new GradientEquirectTexture()
    sky.topColor.set(day > 0.4 ? '#bcd7ff' : '#2b3d66')
    sky.bottomColor.set(day > 0.4 ? '#e0d6c4' : '#332e26')
    sky.update()
    saved.current = { env: scene.environment, bg: scene.background as THREE.Color | null, intensity: scene.environmentIntensity }
    scene.environment = sky
    scene.background = sky
    // an overcast sky is a big, bright source; interiors lit only through windows need it strong
    scene.environmentIntensity = 1.6 + 1.4 * day

    const pt = new WebGLPathTracer(gl)
    pt.renderScale = Math.min(1, 1400 / Math.max(size.width, 1))
    pt.tiles.set(2, 2)
    pt.bounces = 5
    pt.transmissiveBounces = 3
    pt.filterGlossyFactor = 0.5
    pt.minSamples = 1
    pt.multipleImportanceSampling = true
    pt.renderToCanvas = true

    // Edge-aware denoise on the way to the canvas: a few hundred samples in a room lit only
    // through its windows is still speckled, and the alternative is minutes of extra tracing.
    const denoise = new DenoiseMaterial({ sigma: 5, threshold: 0.12, kSigma: 1.5 })
    denoiser.current = denoise
    const quad = new FullScreenQuad(denoise)
    pt.renderToCanvasCallback = (target: THREE.WebGLRenderTarget, renderer: THREE.WebGLRenderer) => {
      denoise.map = target.texture
      denoise.opacity = 1
      const prev = renderer.getRenderTarget()
      renderer.setRenderTarget(null)
      quad.render(renderer)
      renderer.setRenderTarget(prev)
    }
    tracer.current = pt
    ready.current = false
    // Build the BVH synchronously: the async path needs a worker, and a house of this size takes
    // about a second. The HUD shows "preparing" while it blocks.
    const build = () => {
      if (cancelled) return
      pt.setScene(scene, camera)
      ready.current = true
      useStore.setState({ renderBusy: false })
    }
    metered.current = false
    const raf = requestAnimationFrame(() => setTimeout(build, 0))

    return () => {
      cancelled = true
      cancelAnimationFrame(raf)
      ready.current = false
      tracer.current?.dispose()
      tracer.current = null
      for (const o of hidden.current) o.visible = true
      hidden.current = []
      if (saved.current) {
        scene.environment = saved.current.env
        scene.background = saved.current.bg
        scene.environmentIntensity = saved.current.intensity
      }
      denoiser.current = null
      quad.dispose()
      denoise.dispose()
      sky.dispose()
      useStore.setState({ renderBusy: false, renderProgress: 0 })
    }
  }, [active, gl, scene, camera, size.width])

  useFrame(() => {
    const pt = tracer.current
    if (!active || !pt || !ready.current) return
    if (pt.samples >= targetSamples) return
    pt.renderSample()

    // Meter the frame like a camera. A mean over the centre exposes for whatever is in the middle
    // — usually the window — and crushes the room to black, so take a low percentile of the
    // luminance across a wide patch instead: bright windows are a small part of it.
    if (!metered.current && pt.samples >= 6) {
      metered.current = true
      try {
        const t = pt.target
        const w = Math.min(512, t.width)
        const h = Math.min(512, t.height)
        const x = Math.max(0, Math.floor((t.width - w) / 2))
        const y = Math.max(0, Math.floor((t.height - h) / 2))
        const buf = new Float32Array(w * h * 4)
        gl.readRenderTargetPixels(t, x, y, w, h, buf)
        const lums: number[] = []
        for (let i = 0; i < w * h; i += 3) {
          const a = buf[i * 4 + 3] || 1
          const l = (buf[i * 4] * 0.2126 + buf[i * 4 + 1] * 0.7152 + buf[i * 4 + 2] * 0.0722) / a
          if (Number.isFinite(l)) lums.push(l)
        }
        lums.sort((p, q) => p - q)
        const pick = lums.length ? lums[Math.floor(lums.length * 0.45)] : 0.18
        const gain = Math.min(30, Math.max(0.5, 0.16 / Math.max(pick, 1e-4)))
        useStore.setState({ renderGain: gain })
      } catch { /* metering is best-effort */ }
    }

    // Monte-Carlo noise falls as 1/sqrt(samples): smooth hard early so the preview is readable,
    // then back off so the converged render keeps its detail.
    const d = denoiser.current
    if (d) {
      const k = Math.min(1, 8 / Math.sqrt(Math.max(pt.samples, 1)))
      d.threshold = 0.05 + 0.28 * k
      d.sigma = 3 + 5 * k
    }
    gl.toneMappingExposure = useStore.getState().exposure * useStore.getState().renderGain
    const p = Math.min(1, pt.samples / targetSamples)
    const store = useStore.getState()
    if (Math.abs(store.renderProgress - p) > 0.004) useStore.setState({ renderProgress: p })
  }, 1)

  return null
}
