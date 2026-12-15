// A physical sky as an environment map.
//
// The path tracer lights the scene from `scene.environment`. A two-colour gradient gives flat,
// shadowless daylight; a real sky gives the blue zenith, the warm horizon and — crucially — a sun
// disc of the right angular size, which is what produces crisp shadows with soft edges and warm
// light through the windows.
//
// The model is Preetham, the same one three's Sky object draws, evaluated per texel here so the
// tracer can importance-sample it.
import * as THREE from 'three'
import { sunVector, type Site } from './sun'

const E = Math.E
const PI = Math.PI
const UP = new THREE.Vector3(0, 1, 0)

const TOTAL_RAYLEIGH = new THREE.Vector3(5.804542996261093e-6, 1.3562911419845635e-5, 3.0265902468824876e-5)
const MIE_CONST = new THREE.Vector3(1.8399918514433978e14, 2.7798023919660528e14, 4.0790479543861094e14)
const CUTOFF_ANGLE = 1.6110731556870734
const STEEPNESS = 1.5
const EE = 1000.0
const RAYLEIGH_ZENITH = 8.4e3
const MIE_ZENITH = 1.25e3
const SUN_ANGULAR_DIAMETER_COS = 0.999956676946448  // ~0.53°, the real angular size of the sun

const sunIntensity = (cosZenith: number) =>
  EE * Math.max(0, 1 - Math.pow(E, -((CUTOFF_ANGLE - Math.acos(THREE.MathUtils.clamp(cosZenith, -1, 1))) / STEEPNESS)))

const rayleighPhase = (cosTheta: number) => (3 / (16 * PI)) * (1 + cosTheta * cosTheta)

function hgPhase(cosTheta: number, g: number) {
  const g2 = g * g
  const inv = 1 / (4 * PI)
  return inv * ((1 - g2) / Math.pow(1 - 2 * g * cosTheta + g2, 1.5))
}

export interface SkyOptions {
  turbidity?: number
  rayleigh?: number
  mieCoefficient?: number
  mieDirectionalG?: number
  /** multiplies the whole sky; the sun disc keeps its ratio to the sky, so shadows stay physical */
  intensity?: number
  size?: number
  /**
   * Draw the solar disc into the map. Off for path tracing: a disc that covers a fraction of one
   * texel is thousands of times brighter than its neighbours, which no amount of importance
   * sampling resolves — the sun belongs in an analytic directional light, and the map keeps the
   * smooth sky it lights the room with.
   */
  sunDisc?: boolean
  /**
   * Rescale so the average sky above the horizon is 1. The model returns physical radiance, which
   * is the right thing for the tracer and far too bright for a raster environment map, where
   * intensity is a plain multiplier.
   */
  normalize?: boolean
  /**
   * Blend the sky towards neutral (0 = as-is, 1 = grey). A raster pass has no bounce light, so a
   * room lit by pure sky comes out blue; real rooms are filled by warm light off their own floor
   * and walls. This stands in for that, and is not applied to the traced environment, which
   * computes the bounce for real.
   */
  neutralize?: number
}

/**
 * Equirectangular sky for a given sun direction. Float texture: the sun is thousands of times
 * brighter than the sky, which is exactly the dynamic range an 8-bit map would throw away.
 */
export function skyEnvironment(sunDir: THREE.Vector3, opts: SkyOptions = {}): THREE.DataTexture {
  const turbidity = opts.turbidity ?? 3.2
  const rayleigh = opts.rayleigh ?? 1.4
  const mieCoefficient = opts.mieCoefficient ?? 0.005
  const mieG = opts.mieDirectionalG ?? 0.8
  const intensity = opts.intensity ?? 1
  const withDisc = opts.sunDisc ?? true
  const W = opts.size ?? 512
  const H = W / 2

  const sun = sunDir.clone().normalize()
  const sunE = sunIntensity(sun.dot(UP))
  // the model fades the sky towards night as the sun drops below the horizon
  const sunfade = 1 - THREE.MathUtils.clamp(1 - Math.exp((sun.y * 450000) / 450000), 0, 1)
  const rayleighCoefficient = rayleigh - 1 * (1 - sunfade)
  const betaR = TOTAL_RAYLEIGH.clone().multiplyScalar(rayleighCoefficient)
  const c = 0.2 * turbidity * 10e-18
  const betaM = MIE_CONST.clone().multiplyScalar(0.434 * c * mieCoefficient)

  const data = new Float32Array(W * H * 4)
  const dir = new THREE.Vector3()
  for (let y = 0; y < H; y++) {
    const theta = (y + 0.5) / H * PI          // 0 at zenith
    const sinT = Math.sin(theta)
    const cosT = Math.cos(theta)
    // optical depth towards the horizon, from the model
    const zenithAngle = Math.acos(Math.max(0, cosT))
    const inverse = 1 / (Math.cos(zenithAngle) + 0.15 * Math.pow(93.885 - (zenithAngle * 180) / PI, -1.253))
    const sR = RAYLEIGH_ZENITH * inverse
    const sM = MIE_ZENITH * inverse
    const fex = new THREE.Vector3(
      Math.exp(-(betaR.x * sR + betaM.x * sM)),
      Math.exp(-(betaR.y * sR + betaM.y * sM)),
      Math.exp(-(betaR.z * sR + betaM.z * sM)),
    )
    for (let x = 0; x < W; x++) {
      const phi = ((x + 0.5) / W) * 2 * PI - PI
      dir.set(sinT * Math.sin(phi), cosT, sinT * Math.cos(phi))
      const cosTheta = dir.dot(sun)

      const rPhase = rayleighPhase(cosTheta * 0.5 + 0.5)
      const mPhase = hgPhase(cosTheta, mieG)
      const num = new THREE.Vector3(
        betaR.x * rPhase + betaM.x * mPhase,
        betaR.y * rPhase + betaM.y * mPhase,
        betaR.z * rPhase + betaM.z * mPhase,
      )
      const den = new THREE.Vector3(betaR.x + betaM.x, betaR.y + betaM.y, betaR.z + betaM.z)
      const lin = new THREE.Vector3(
        Math.pow(sunE * (num.x / den.x) * (1 - fex.x), 1.5),
        Math.pow(sunE * (num.y / den.y) * (1 - fex.y), 1.5),
        Math.pow(sunE * (num.z / den.z) * (1 - fex.z), 1.5),
      )
      const mixK = THREE.MathUtils.clamp(Math.pow(1 - sun.dot(UP), 5), 0, 1)
      lin.set(
        lin.x * (1 - mixK) + lin.x * mixK * Math.pow(sunE * (num.x / den.x) * fex.x, 0.5),
        lin.y * (1 - mixK) + lin.y * mixK * Math.pow(sunE * (num.y / den.y) * fex.y, 0.5),
        lin.z * (1 - mixK) + lin.z * mixK * Math.pow(sunE * (num.z / den.z) * fex.z, 0.5),
      )

      // the solar disc, at its true angular size
      const sundisk = withDisc
        ? THREE.MathUtils.smoothstep(cosTheta, SUN_ANGULAR_DIAMETER_COS, SUN_ANGULAR_DIAMETER_COS + 0.000018)
        : 0
      const l0 = new THREE.Vector3(
        0.1 * fex.x + sunE * 19000 * fex.x * sundisk,
        0.1 * fex.y + sunE * 19000 * fex.y * sundisk,
        0.1 * fex.z + sunE * 19000 * fex.z * sundisk,
      )

      // below the horizon: dim ground bounce rather than black, so interiors are not lit from
      // nowhere and exteriors have something under them
      const ground = cosT < 0 ? Math.min(1, -cosT * 3) : 0
      const i = (y * W + x) * 4
      const sky = new THREE.Vector3((lin.x + l0.x) * 0.04, (lin.y + l0.y) * 0.04, (lin.z + l0.z) * 0.04)
      if (ground > 0) {
        const g = 0.25 * (1 - ground * 0.7)
        sky.lerp(new THREE.Vector3(sky.x * 0.35 + g * 0.28, sky.y * 0.35 + g * 0.26, sky.z * 0.35 + g * 0.22), ground)
      }
      data[i] = sky.x * intensity
      data[i + 1] = sky.y * intensity
      data[i + 2] = sky.z * intensity
      data[i + 3] = 1
    }
  }

  const neutral = opts.neutralize ?? 0
  if (neutral > 0) {
    const warm = [1.0, 0.955, 0.895]
    for (let i = 0; i < data.length; i += 4) {
      const l = data[i] * 0.2126 + data[i + 1] * 0.7152 + data[i + 2] * 0.0722
      for (let c = 0; c < 3; c++) data[i + c] += (l * warm[c] - data[i + c]) * neutral
    }
  }

  if (opts.normalize) {
    let sum = 0
    let n = 0
    for (let y = 0; y < H / 2; y++) {  // upper hemisphere only
      for (let x = 0; x < W; x++) {
        const i = (y * W + x) * 4
        sum += data[i] * 0.2126 + data[i + 1] * 0.7152 + data[i + 2] * 0.0722
        n++
      }
    }
    const k = n && sum > 1e-6 ? n / sum : 1
    for (let i = 0; i < data.length; i += 4) {
      data[i] *= k; data[i + 1] *= k; data[i + 2] *= k
    }
  }

  const tex = new THREE.DataTexture(data, W, H, THREE.RGBAFormat, THREE.FloatType)
  tex.mapping = THREE.EquirectangularReflectionMapping
  tex.colorSpace = THREE.NoColorSpace  // already linear radiance
  tex.minFilter = THREE.LinearFilter
  tex.magFilter = THREE.LinearFilter
  tex.generateMipmaps = false
  tex.needsUpdate = true
  return tex
}

/** Sun direction for the sky map: the real one, held just above the horizon at night (the map is
 *  normalised, so a black sky cannot be; its intensity carries night instead). */
export function sunDirection(t: number, month: number, site?: Site): THREE.Vector3 {
  const [x, y, z] = sunVector(t, month, site)
  return new THREE.Vector3(x, Math.max(0.02, y), z).normalize()
}
