// Screen-space effects (ambient occlusion, bloom, tone mapping, antialiasing). Their library is a
// sizeable download of its own, so the first frames draw without them and they fade in.
import { EffectComposer, N8AO, Bloom, SMAA, ToneMapping } from '@react-three/postprocessing'
import { ToneMappingMode } from 'postprocessing'
import { useEffect, useRef } from 'react'
import { useThree } from '@react-three/fiber'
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
  // the composer sizes its buffers when the canvas is resized, not when its pixel ratio changes
  const composer = useRef<{ setSize: (w: number, h: number) => void }>(null)
  const dpr = useThree((s) => s.viewport.dpr)
  const size = useThree((s) => s.size)
  useEffect(() => { composer.current?.setSize(size.width, size.height) }, [dpr, size])
  // The splat renderer draws with its own passes; running SSAO over it produces speckle, so
  // ambient occlusion is skipped whenever a splat is on screen.
  const splatsOn = useStore((s) => s.showSplats && s.scenes.some((sc) => sc.url))
  // the composer builds its passes once, so a change of configuration has to remount it
  if (quality === 'fast' || splatsOn) {
    return (
      <EffectComposer ref={composer as never} key="plain" enableNormalPass={false}>
        <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
        <SMAA />
      </EffectComposer>
    )
  }
  return (
    <EffectComposer ref={composer as never} key={`ao-${quality}`} enableNormalPass={false} multisampling={quality === 'high' ? 4 : 0}>
      {/* works from depth alone, so the scene is not drawn a second time for its normals */}
      <N8AO aoRadius={0.6} distanceFalloff={0.6} intensity={2.2} quality={quality === 'high' ? 'high' : 'medium'} halfRes={quality !== 'high'} />
      <Bloom intensity={0.25} luminanceThreshold={0.9} luminanceSmoothing={0.3} mipmapBlur />
      <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
      <SMAA />
    </EffectComposer>
  )
}
