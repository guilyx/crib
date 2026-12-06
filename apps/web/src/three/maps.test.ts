import { describe, expect, it } from 'vitest'
import { mapsFrom } from './maps'

// three's packDepthToRGBA, as the GPU writes it
const pack = (v: number): number[] => {
  if (v >= 1) return [255, 255, 255, 255]
  let vuf = Math.floor(v * 16777216); const af = v * 16777216 - vuf
  const bf = vuf / 256 - Math.floor(vuf / 256); vuf = Math.floor(vuf / 256)
  const gf = vuf / 256 - Math.floor(vuf / 256); vuf = Math.floor(vuf / 256)
  return [vuf, Math.round(gf * 256), Math.round(bf * 256), Math.round(af * 255)]
}
const near = 0.05, far = 300
const toBuffer = (dist: number) => (2 * near * far / dist - (far + near)) / -(far - near) * 0.5 + 0.5 // view distance → window depth

/** An 8 × 6 view, rows top-down: sky on the top row, a wall 4 m away, a cabinet 2 m away in the
 *  middle columns, a floor turning away on the bottom row. GL rows are written bottom-up. */
function view() {
  const w = 8, h = 6, packed = new Uint8Array(w * h * 4), normals = new Uint8Array(w * h * 4)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const sky = y === 0, cabinet = x >= 3 && x <= 4 && y >= 2, floor = y === h - 1 && !cabinet
    const j = ((h - 1 - y) * w + x) * 4
    packed.set(pack(sky ? 1 : toBuffer(cabinet ? 2 : 4)), j)
    normals.set(sky ? [0, 0, 0, 0] : floor ? [128, 255, 128, 255] : [128, 128, 255, 255], j) // up, or towards the camera
  }
  return { packed, normals, w, h }
}

describe('control maps', () => {
  const { packed, normals, w, h } = view()
  const { depth, edges } = mapsFrom(packed, normals, w, h, { near, far })
  const px = (img: { data: Uint8ClampedArray }, x: number, y: number) => img.data[(y * w + x) * 4]

  it('reads depth back from the GPU packing, near white and far black, sky black', () => {
    expect(px(depth, 3, 3)).toBe(255) // the cabinet, nearest
    expect(px(depth, 0, 2)).toBe(0) // the wall, farthest
    expect(px(depth, 0, 0)).toBe(0) // sky
    expect(depth.width).toBe(8)
  })

  it('draws edges where things overlap, where the surface turns and against the sky, not on flat walls', () => {
    expect(px(edges, 2, 3)).toBe(255) // wall | cabinet
    expect(px(edges, 0, 0)).toBe(255) // sky above the wall
    expect(px(edges, 0, 4)).toBe(255) // wall above the floor: a crease at the same depth
    expect(px(edges, 0, 2)).toBe(0) // flat wall
    expect(px(edges, 3, 3)).toBe(0) // inside the cabinet
  })
})
