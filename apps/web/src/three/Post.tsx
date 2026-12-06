// Screen-space effects (ambient occlusion, bloom, tone mapping, antialiasing). Their library is a
// sizeable download of its own, so the first frames draw without them and they fade in.
import { EffectComposer, SSAO, Bloom, SMAA, ToneMapping } from '@react-three/postprocessing'
import { BlendFunction, ToneMappingMode } from 'postprocessing'
import { useStore } from '../store/useStore'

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
