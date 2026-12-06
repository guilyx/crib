// Furniture of one's own: a .glb from a shop, Sketchfab, Polycam or Blender, measured on the way in.
import { Box3, Vector3 } from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'

export type Size = [number, number, number]

/** glTF is in metres, but some tools export centimetres or millimetres: a sofa 220 units wide is
 *  2.2 m, not 220. Furniture is 0.3 to 3 m across, which is 30–300 in centimetres and 300–3000 in
 *  millimetres, so the largest side tells the unit. Rounded to the millimetre. */
export function inMetres(size: Size): Size {
  const m = Math.max(...size)
  const k = m > 300 ? 0.001 : m > 20 ? 0.01 : 1
  return size.map((v) => Math.round(v * k * 1000) / 1000) as Size
}

/** Width, height and depth of a .glb, in metres. */
export async function measure(data: ArrayBuffer): Promise<Size> {
  const gltf = await new GLTFLoader().parseAsync(data, '')
  const s = new Box3().setFromObject(gltf.scene).getSize(new Vector3())
  if (!(s.x > 0 && s.y > 0 && s.z > 0)) throw new Error('this model has no visible geometry')
  return inMetres([s.x, s.y, s.z])
}
