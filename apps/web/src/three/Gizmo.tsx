import { useEffect, useMemo } from 'react'
import * as THREE from 'three'
import { useThree } from '@react-three/fiber'
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js'

/**
 * Move/rotate/scale handles for one object.
 *
 * Uses three's own TransformControls rather than the drei wrapper: since three r170 the control is
 * a `Controls`, not an `Object3D`, and only its `getHelper()` belongs in the scene graph. The
 * wrapper still adds the control itself, which then throws on every matrix update.
 */
export function Gizmo({ object, mode, onCommit, showY = true }: {
  object: THREE.Object3D | null
  mode: 'translate' | 'rotate' | 'scale'
  onCommit: () => void
  showY?: boolean
}) {
  const camera = useThree((s) => s.camera)
  const gl = useThree((s) => s.gl)
  const scene = useThree((s) => s.scene)
  const orbit = useThree((s) => s.controls) as { enabled: boolean } | null

  const controls = useMemo(() => new TransformControls(camera, gl.domElement), [camera, gl])

  useEffect(() => {
    const helper = controls.getHelper()
    helper.userData.noPathTrace = true
    scene.add(helper)
    return () => {
      scene.remove(helper)
      controls.detach()
      controls.dispose()
    }
  }, [controls, scene])

  // don't orbit the camera while dragging a handle
  useEffect(() => {
    const onDrag = (e: { value: boolean }) => { if (orbit) orbit.enabled = !e.value }
    const onUp = () => onCommit()
    controls.addEventListener('dragging-changed', onDrag as never)
    controls.addEventListener('mouseUp', onUp as never)
    return () => {
      controls.removeEventListener('dragging-changed', onDrag as never)
      controls.removeEventListener('mouseUp', onUp as never)
    }
  }, [controls, orbit, onCommit])

  useEffect(() => {
    if (object) controls.attach(object)
    else controls.detach()
  }, [object, controls])

  useEffect(() => {
    controls.setMode(mode)
    controls.setTranslationSnap(0.05)
    controls.setRotationSnap(Math.PI / 24)
    controls.setScaleSnap(0.05)
    controls.showX = mode !== 'rotate'
    controls.showZ = mode !== 'rotate'
    controls.showY = mode === 'rotate' ? true : showY
    controls.size = 0.9
  }, [controls, mode, showY])

  return null
}
