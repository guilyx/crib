// Static geometry batching.
//
// Every <mesh> is a draw call per pass (main, shadow map, SSAO normals). A house drawn as one box
// per wall skin, one per skirting board and one per furniture part costs thousands of draw calls
// a frame; merging the boxes that share a material into one geometry costs one.
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

export interface BoxSpec { center: readonly [number, number, number]; size: readonly [number, number, number]; rotY?: number }

/** Triangles in a 1×1×1-segment BoxGeometry: a merged batch maps triangle → source box with this. */
export const BOX_TRIS = 12

const tmp = new THREE.Matrix4()
const q = new THREE.Quaternion()
const up = new THREE.Vector3(0, 1, 0)

export function boxGeometry(b: BoxSpec): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(b.size[0], b.size[1], b.size[2])
  q.setFromAxisAngle(up, b.rotY ?? 0)
  tmp.compose(new THREE.Vector3(...b.center), q, new THREE.Vector3(1, 1, 1))
  return g.applyMatrix4(tmp)
}

/**
 * Merge geometries (all indexed, same attributes) into one, disposing the inputs. Group data is
 * dropped: the batch is drawn with a single material.
 */
export function mergeAll(parts: THREE.BufferGeometry[]): THREE.BufferGeometry | null {
  if (!parts.length) return null
  for (const p of parts) p.clearGroups()
  const out = parts.length === 1 ? parts[0] : mergeGeometries(parts, false)
  if (parts.length > 1) for (const p of parts) p.dispose()
  if (!out) throw new Error('mergeGeometries failed: inconsistent attributes')
  out.computeBoundingSphere()
  out.computeBoundingBox()
  return out
}

/**
 * Batch boxes by a key (usually a material), remembering which source id each box came from, so
 * a pointer hit on the merged mesh (`faceIndex`) can still be resolved to the wall it belongs to.
 */
export function batchBoxes<T extends BoxSpec & { id: string }>(boxes: T[], keyOf: (b: T) => string) {
  const groups = new Map<string, T[]>()
  for (const b of boxes) {
    const k = keyOf(b)
    const g = groups.get(k)
    if (g) g.push(b)
    else groups.set(k, [b])
  }
  return [...groups].map(([key, list]) => ({
    key,
    geometry: mergeAll(list.map(boxGeometry))!,
    ids: list.map((b) => b.id),
  }))
}

/** Source id of the box hit at `faceIndex` in a batch built by batchBoxes. */
export const idAtFace = (ids: string[], faceIndex: number | null | undefined) =>
  faceIndex == null ? null : ids[Math.floor(faceIndex / BOX_TRIS)] ?? null
