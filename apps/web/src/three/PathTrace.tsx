import { daylight } from '../lib/sun'
import { useEffect, useRef } from 'react'
import * as THREE from 'three'
import { useFrame, useThree } from '@react-three/fiber'
import { WebGLPathTracer, DenoiseMaterial } from 'three-gpu-pathtracer'
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js'
import { sceneRef, useStore } from '../store/useStore'

/**
 * Clamps outlier pixels ("fireflies") to twice the brightest of their neighbours.
 *
 * A stray path through a small bright source lands thousands of times brighter than the pixels
 * around it. Averaging never removes it in a reasonable number of samples, and an edge-aware
 * denoiser protects it — it looks exactly like a highlight. Clamping against the neighbourhood is
 * what production renderers do, and costs one pass.
 */
class FireflyClampMaterial extends THREE.ShaderMaterial {
  constructor() {
    super({
      uniforms: { map: { value: null }, strength: { value: 2.0 } },
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: `
        uniform sampler2D map;
        uniform float strength;
        varying vec2 vUv;
        float lum(vec3 c){ return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
        void main() {
          ivec2 size = textureSize(map, 0);
          ivec2 px = ivec2(vUv * vec2(size));
          vec4 c = texelFetch(map, px, 0);
          float neighbour = 0.0;
          for (int dy = -1; dy <= 1; dy++) {
            for (int dx = -1; dx <= 1; dx++) {
              if (dx == 0 && dy == 0) continue;
              ivec2 q = clamp(px + ivec2(dx, dy), ivec2(0), size - ivec2(1));
              neighbour = max(neighbour, lum(texelFetch(map, q, 0).rgb));
            }
          }
          float l = lum(c.rgb);
          float cap = neighbour * strength + 1e-4;
          gl_FragColor = vec4(l > cap ? c.rgb * (cap / l) : c.rgb, c.a);
        }
      `,
    })
  }
}
import { skyEnvironment, sunDirection } from '../lib/sky'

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
  const metered = useRef(0)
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
      const light = o as THREE.Light
      // The sky lights the room from the environment map; the sun stays an analytic directional
      // light, which the tracer samples exactly instead of hunting for a one-texel disc. Every
      // other light (hemisphere fill, the rect area lights standing in for windows) would
      // double-count what the sky already does.
      const skip = o.userData?.noPathTrace || o.type === 'Sky' ||
        (light.isLight && !(light as THREE.DirectionalLight).isDirectionalLight) ||
        ((o as THREE.Mesh).isMesh && ((o as THREE.Mesh).material as THREE.Material)?.type === 'ShaderMaterial')
      if (skip && o.visible) { o.visible = false; hidden.current.push(o) }
    })

    // A real sky with a sun disc at its true angular size: the tracer importance-samples it, so
    // the sun casts crisp shadows with soft edges and the sky fills the rest — the same light a
    // photograph of the room would have.
    const st = useStore.getState()
    // at night the sky map is the dim one of the horizon, turned right down: the lamps light the room
    const sky = skyEnvironment(sunDirection(st.sun, st.month, st.design.site), { intensity: 0.9 * (0.02 + 0.98 * daylight(st.sun, st.month, st.design.site)), sunDisc: false, size: 768 })
    saved.current = { env: scene.environment, bg: scene.background as THREE.Color | null, intensity: scene.environmentIntensity }
    scene.environment = sky
    scene.background = sky
    scene.environmentIntensity = 1

    const pt = new WebGLPathTracer(gl)
    pt.renderScale = Math.min(1, 1400 / Math.max(size.width, 1))
    // one tile: with 2x2, neighbouring pixels hold different sample counts at any instant,
    // which shows up as a checkerboard on smooth gradients that never averages out
    pt.tiles.set(1, 1)
    pt.bounces = 6
    pt.transmissiveBounces = 3
    pt.filterGlossyFactor = 1.0  // blurs the sharpest glossy paths: far fewer fireflies
    pt.minSamples = 1
    pt.multipleImportanceSampling = true
    pt.renderToCanvas = true

    // Edge-aware denoise on the way to the canvas: a few hundred samples in a room lit only
    // through its windows is still speckled, and the alternative is minutes of extra tracing.
    const denoise = new DenoiseMaterial({ sigma: 5, threshold: 0.12, kSigma: 1.5 })
    denoiser.current = denoise
    const quad = new FullScreenQuad(denoise)
    const clampMat = new FireflyClampMaterial()
    const clampQuad = new FullScreenQuad(clampMat)
    // straight copy, for comparing against the denoised result
    const plainMat = new THREE.ShaderMaterial({
      uniforms: { map: { value: null } },
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: `uniform sampler2D map; varying vec2 vUv; void main(){ gl_FragColor = texture2D(map, vUv);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    })
    const plainQuad = new FullScreenQuad(plainMat)
    let temp: THREE.WebGLRenderTarget | null = null
    pt.renderToCanvasCallback = (target: THREE.WebGLRenderTarget, renderer: THREE.WebGLRenderer) => {
      if (!temp || temp.width !== target.width || temp.height !== target.height) {
        temp?.dispose()
        temp = new THREE.WebGLRenderTarget(target.width, target.height, { type: THREE.FloatType })
      }
      const prev = renderer.getRenderTarget()
      clampMat.uniforms.map.value = target.texture
      renderer.setRenderTarget(temp)
      clampQuad.render(renderer)
      renderer.setRenderTarget(null)
      if (useStore.getState().denoise) {
        denoise.map = temp.texture
        denoise.opacity = 1
        quad.render(renderer)
      } else {
        plainMat.uniforms.map.value = temp.texture
        plainQuad.render(renderer)
      }
      renderer.setRenderTarget(prev)
    }
    tracer.current = pt
    ;(window as unknown as { __cribPT?: unknown }).__cribPT = pt  // headless diagnostics
    sceneRef.present = () => { if (ready.current && pt.samples > 0) pt.renderToCanvasCallback(pt.target, gl, quad) }
    ready.current = false
    // Build the BVH synchronously: the async path needs a worker, and a house of this size takes
    // about a second. The HUD shows "preparing" while it blocks.
    const build = () => {
      if (cancelled) return
      pt.setScene(scene, camera)
      ready.current = true
      useStore.setState({ renderBusy: false })
    }
    metered.current = 0
    const raf = requestAnimationFrame(() => setTimeout(build, 0))

    return () => {
      cancelled = true
      cancelAnimationFrame(raf)
      ready.current = false
      sceneRef.present = null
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
      clampQuad.dispose()
      clampMat.dispose()
      plainQuad.dispose()
      plainMat.dispose()
      temp?.dispose()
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
    // Meter once the image has settled, then once more as it converges: the first handful of
    // samples are far too noisy to expose from.
    const stage = pt.samples >= 96 ? 2 : pt.samples >= 24 ? 1 : 0
    if (stage > metered.current) {
      metered.current = stage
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
        const gain = Math.min(12, Math.max(0.25, 0.16 / Math.max(pick, 1e-4)))
        useStore.setState({ renderGain: gain })
      } catch { /* metering is best-effort */ }
    }

    // Monte-Carlo noise falls as 1/sqrt(samples): smooth hard early so the preview is readable,
    // then back off so the converged render keeps its detail.
    const d = denoiser.current
    if (d) {
      // Noise on a bright flat wall has a large *absolute* amplitude, so an edge-aware filter
      // keeps it unless the threshold stays generous even at high sample counts. Flat walls have
      // no detail to lose.
      const k = Math.min(1, 8 / Math.sqrt(Math.max(pt.samples, 1)))
      d.threshold = 0.07 + 0.2 * k
      d.sigma = 3.5 + 4 * k
    }
    gl.toneMappingExposure = useStore.getState().exposure * useStore.getState().renderGain
    const p = Math.min(1, pt.samples / targetSamples)
    const store = useStore.getState()
    if (Math.abs(store.renderProgress - p) > 0.004) useStore.setState({ renderProgress: p })
  }, 1)

  return null
}
