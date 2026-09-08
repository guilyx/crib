import { useEffect, useMemo } from 'react'
import * as THREE from 'three'
import { useFrame, useThree } from '@react-three/fiber'
import { useStore } from '../store/useStore'
import { applyDemoState, demoClock, poseAt, preloadPoses } from '../demo'

/** Drives the camera along the scripted demo path (auto-play, or externally clocked). */
export function DemoRig() {
  const { camera } = useThree()
  const out = useMemo(() => ({ pos: new THREE.Vector3(), look: new THREE.Vector3(), fov: undefined as number | undefined }), [])
  const scenes = useStore((s) => s.scenes)
  useEffect(() => { applyDemoState(demoClock.t); if (scenes.length) void preloadPoses() }, [scenes])
  useFrame((_, dt) => {
    if (!demoClock.manual && demoClock.playing) {
      demoClock.t += Math.min(dt, 0.1)
      applyDemoState(demoClock.t)
    }
    poseAt(demoClock.t, out)
    camera.position.copy(out.pos)
    camera.lookAt(out.look)
    // splat shots borrow the source photo's optics so the cross-fade lines up
    const cam = camera as THREE.PerspectiveCamera
    const fov = out.fov ?? 70
    if (Math.abs(cam.fov - fov) > 1e-3) { cam.fov = fov; cam.updateProjectionMatrix() }
  })
  return null
}
