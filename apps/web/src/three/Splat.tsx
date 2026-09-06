import { useEffect, useMemo, useRef, useState } from 'react'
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
    v = new GaussianSplats3D.DropInViewer({
      gpuAcceleratedSort: false,
      sharedMemoryForWorkers: false, // no COOP/COEP headers needed on a plain local server
      sphericalHarmonicsDegree: Math.min(2, meta.shDegree ?? 0),
      dynamicScene: false,
      freeIntermediateSplatData: true,
    })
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
  if (tf?.visible === false || !viewer) return null
  return (
    <group position={t} rotation={r} scale={s} visible={ready}>
      <group quaternion={q}>
        <group position={up ? [-up.center[0], -up.center[1], -up.center[2]] : [0, 0, 0]}>
          <primitive object={viewer} />
        </group>
      </group>
    </group>
  )
}

export function Splats() {
  const scenes = useStore((s) => s.scenes)
  const show = useStore((s) => s.showSplats)
  if (!show) return null
  return <>{scenes.filter((m) => m.url).map((m) => <SplatScene key={m.id} meta={m} />)}</>
}
