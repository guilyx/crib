// An imported .glb drawn at the size the catalogue holds for it: centred, standing on the floor.
// Loaded only when a project has one; a missing or broken file leaves the box in its place.
import { Component, Suspense, useMemo, type ReactNode } from 'react'
import { useLoader } from '@react-three/fiber'
import { Box3, Group, Vector3, type Mesh } from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'

type Size = [number, number, number]

function Loaded({ url, size }: { url: string; size: Size }) {
  const gltf = useLoader(GLTFLoader, url)
  const [w, h, d] = size
  const obj = useMemo(() => {
    const model = gltf.scene.clone(true) // geometry and materials shared between copies
    const b = new Box3().setFromObject(model)
    const s = b.getSize(new Vector3()), c = b.getCenter(new Vector3())
    model.position.set(-c.x, -b.min.y, -c.z)
    model.traverse((o) => { if ((o as Mesh).isMesh) o.castShadow = o.receiveShadow = true })
    const g = new Group()
    g.add(model)
    g.scale.set(w / (s.x || 1), h / (s.y || 1), d / (s.z || 1))
    return g
  }, [gltf, w, h, d])
  return <primitive object={obj} />
}

class OrElse extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  render() { return this.state.failed ? this.props.fallback : this.props.children }
}

export default function ImportedModel({ url, size, fallback }: { url: string; size: Size; fallback: ReactNode }) {
  return <OrElse fallback={fallback}><Suspense fallback={fallback}><Loaded url={url} size={size} /></Suspense></OrElse>
}
