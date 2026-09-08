import { useEffect, useMemo, useRef, useState } from 'react'
import { TransformControls } from '@react-three/drei'
import * as THREE from 'three'
import * as GaussianSplats3D from '@mkkellogg/gaussian-splats-3d'
import { useStore } from '../store/useStore'
import type { SceneMeta } from '../lib/types'

/**
 * One Gaussian-splat scene rendered through @mkkellogg/gaussian-splats-3d's DropInViewer.
 * Hierarchy: [design transform] > [upright rotation from scene.json] > [centre at origin] > splats
 */
function SplatScene({ meta }: { meta: SceneMeta }) {
  const tf = useStore((s) => s.design.scenes[meta.id])
  const [viewer, setViewer] = useState<GaussianSplats3D.DropInViewer | null>(null)
  const [ready, setReady] = useState(false)
  const progress = useRef(0)

  useEffect(() => {
    const url = meta.url
    if (!url) return
    let cancelled = false
    let v: GaussianSplats3D.DropInViewer | null = null
    const timer = setTimeout(() => {
    if (cancelled) return
    // `antialiased` is supported at runtime but missing from the shipped typings
    v = new GaussianSplats3D.DropInViewer({
      gpuAcceleratedSort: false,
      sharedMemoryForWorkers: false, // no COOP/COEP headers needed on a plain local server
      sphericalHarmonicsDegree: Math.min(2, meta.shDegree ?? 0),
      antialiased: true, // splat-space low-pass filter: kills the shimmering dots on close-ups
      dynamicScene: true, // parent-group transforms (alignment gizmo) must apply at render time
      freeIntermediateSplatData: true,
    } as ConstructorParameters<typeof GaussianSplats3D.DropInViewer>[0])
    setViewer(v)
    setReady(false)
    v.addSplatScene(url, {
      showLoadingUI: false,
      splatAlphaRemovalThreshold: 5,
      progressiveLoad: false,
      onProgress: (p: number) => { progress.current = p },
    }).then(() => { if (!cancelled) setReady(true) })
      .catch((e: Error) => { if (!cancelled) useStore.setState({ error: `splat "${meta.id}" : ${e.message}` }) })
    }, 50)
    return () => {
      cancelled = true
      clearTimeout(timer)
      setViewer(null)
      v?.dispose().catch(() => { /* already disposed */ })
    }
  }, [meta.id, meta.url, meta.shDegree])

  const up = meta.upright
  const q = useMemo(() => (up ? new THREE.Quaternion(...up.quaternion) : new THREE.Quaternion()), [up])
  const t: [number, number, number] = tf?.position ?? meta.transform?.position ?? [0, 0, 0]
  const r: [number, number, number] = tf?.rotation ?? meta.transform?.rotation ?? [0, 0, 0]
  const s = tf?.scale ?? meta.transform?.scale ?? 1
  const selected = useStore((st) => st.selectedId === `scene:${meta.id}`)
  const mode = useStore((st) => st.mode)
  const tool = useStore((st) => st.tool)
  const setScene = useStore((st) => st.setScene)
  const gref = useRef<THREE.Group>(null)
  if (tf?.visible === false || !viewer) return null
  const body = (
    <group ref={gref} position={t} rotation={r} scale={s} visible={ready}>
      <group quaternion={q}>
        <group position={up ? [-up.center[0], -up.center[1], -up.center[2]] : [0, 0, 0]}>
          <primitive object={viewer} />
        </group>
      </group>
      {selected && up && <mesh><sphereGeometry args={[up.extent * 0.05]} /><meshBasicMaterial color="#4fb3ff" wireframe /></mesh>}
    </group>
  )
  const gizmo = selected && mode === 'design' && (tool === 'translate' || tool === 'rotate' || tool === 'scale')
  if (!gizmo) return body
  const commit = () => {
    const g = gref.current
    if (!g) return
    setScene(meta.id, { position: [g.position.x, g.position.y, g.position.z], rotation: [g.rotation.x, g.rotation.y, g.rotation.z], scale: g.scale.x })
  }
  return (
    <TransformControls object={gref as unknown as React.RefObject<THREE.Object3D>} mode={tool} size={1}
      showX={tool !== 'rotate'} showZ={tool !== 'rotate'} translationSnap={0.05} rotationSnap={Math.PI / 36}
      onMouseUp={commit}>
      {body}
    </TransformControls>
  )
}

export function Splats() {
  const scenes = useStore((s) => s.scenes)
  const show = useStore((s) => s.showSplats)
  if (!show) return null
  return <>{scenes.filter((m) => m.url).map((m) => <SplatScene key={m.id} meta={m} />)}</>
}
