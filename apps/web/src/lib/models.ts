// Furniture of one's own: a .glb from a shop, Sketchfab, Polycam or Blender, measured on the way in.
// Pure: no three.js, so the MCP server measures models the same way the app does.

export type Size = [number, number, number]

/** glTF is in metres, but some tools export centimetres or millimetres: a sofa 220 units wide is
 *  2.2 m, not 220. Furniture is 0.3 to 3 m across, which is 30–300 in centimetres and 300–3000 in
 *  millimetres, so the largest side tells the unit. Rounded to the millimetre. */
export function inMetres(size: Size): Size {
  const m = Math.max(...size)
  const k = m > 300 ? 0.001 : m > 20 ? 0.01 : 1
  return size.map((v) => Math.round(v * k * 1000) / 1000) as Size
}

type M = number[] // 4×4, column-major, as glTF stores it
const mul = (a: M, b: M): M => Array.from({ length: 16 }, (_, i) => {
  const c = i >> 2, r = i & 3
  return a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3]
})
/** translation × rotation (quaternion) × scale */
const trs = (t = [0, 0, 0], [x, y, z, w] = [0, 0, 0, 1], s = [1, 1, 1]): M => [
  (1 - 2 * (y * y + z * z)) * s[0], 2 * (x * y + z * w) * s[0], 2 * (x * z - y * w) * s[0], 0,
  2 * (x * y - z * w) * s[1], (1 - 2 * (x * x + z * z)) * s[1], 2 * (y * z + x * w) * s[1], 0,
  2 * (x * z + y * w) * s[2], 2 * (y * z - x * w) * s[2], (1 - 2 * (x * x + y * y)) * s[2], 0,
  t[0], t[1], t[2], 1,
]
// a normalized integer accessor stores its bounds in integer units
const NORM: Record<number, number> = { 5120: 127, 5121: 255, 5122: 32767, 5123: 65535 }

/** Width, height and depth of a .glb, in metres. Read from the bounds glTF requires on every mesh's
 *  positions, carried through the node transforms: the geometry and textures are never decoded. */
export async function measure(data: ArrayBuffer | Uint8Array): Promise<Size> {
  const b = data instanceof Uint8Array ? data : new Uint8Array(data)
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength)
  if (b.length < 20 || v.getUint32(0, true) !== 0x46546c67 || v.getUint32(16, true) !== 0x4e4f534a) throw new Error('a .glb file (binary glTF) is expected')
  const g = JSON.parse(new TextDecoder().decode(b.subarray(20, 20 + v.getUint32(12, true))))
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity]
  const visit = (n: number, parent: M, depth: number) => {
    const node = g.nodes?.[n]
    if (!node || depth > 64) return
    const m = mul(parent, node.matrix ?? trs(node.translation, node.rotation, node.scale))
    for (const p of g.meshes?.[node.mesh]?.primitives ?? []) {
      const a = g.accessors?.[p.attributes?.POSITION]
      if (!a?.min || !a.max) continue
      const k = a.normalized ? NORM[a.componentType] ?? 1 : 1
      for (let c = 0; c < 8; c++) {
        const q = [0, 1, 2].map((i) => ((c >> i) & 1 ? a.max[i] : a.min[i]) / k)
        for (let i = 0; i < 3; i++) {
          const w = m[i] * q[0] + m[4 + i] * q[1] + m[8 + i] * q[2] + m[12 + i]
          lo[i] = Math.min(lo[i], w); hi[i] = Math.max(hi[i], w)
        }
      }
    }
    for (const c of node.children ?? []) visit(c, m, depth + 1)
  }
  for (const n of g.scenes?.[g.scene ?? 0]?.nodes ?? []) visit(n, trs(), 0)
  const s = [0, 1, 2].map((i) => hi[i] - lo[i]) as Size
  if (!(s[0] > 0 && s[1] > 0 && s[2] > 0)) throw new Error('this model has no visible geometry')
  return inMetres(s)
}
