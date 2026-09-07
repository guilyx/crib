import { useEffect, useMemo } from 'react'
import * as THREE from 'three'
import { useFrame, useThree } from '@react-three/fiber'
import { applyDemoState, demoClock, poseAt } from '../demo'

/** Drives the camera along the scripted demo path (auto-play, or externally clocked). */
export function DemoRig() {
  const { camera } = useThree()
  const out = useMemo(() => ({ pos: new THREE.Vector3(), look: new THREE.Vector3() }), [])
  useEffect(() => { applyDemoState(demoClock.t) }, [])
  useFrame((_, dt) => {
    if (!demoClock.manual && demoClock.playing) {
      demoClock.t += Math.min(dt, 0.1)
      applyDemoState(demoClock.t)
    }
    poseAt(demoClock.t, out)
    camera.position.copy(out.pos)
    camera.lookAt(out.look)
  })
  return null
}
