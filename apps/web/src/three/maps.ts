// What an image model needs to restyle a room without moving a wall: the depth and the edges of the
// exact view, rendered from the geometry rather than guessed from a picture.
import * as THREE from 'three'

/** Hides what is not the building or its furniture (helpers, gizmos, sky, splats, glass); returns
 *  the undo. */
export function hideAllButModel(scene: THREE.Object3D): () => void {
  const hidden: THREE.Object3D[] = []
  scene.traverse((o) => {
    const skip = o.userData?.noPathTrace || o.type === 'Sky' || !!(o as { splatMesh?: unknown }).splatMesh ||
      ((o as THREE.Mesh).isMesh && ((o as THREE.Mesh).material as THREE.Material)?.type === 'ShaderMaterial') ||
      (o as THREE.Line).isLine || (o as THREE.Points).isPoints || (o as THREE.Sprite).isSprite
    if (skip && o.visible) { o.visible = false; hidden.push(o) }
  })
  return () => { for (const o of hidden) o.visible = true }
}

/** three's RGBA depth packing, read back: 0 at the near plane, 1 at the far one. */
const unpack = (b: Uint8Array, i: number) => b[i] / 256 + b[i + 1] / 65536 + b[i + 2] / 16777216 + b[i + 3] / (255 * 16777216)

/** Depth (near is white, as depth ControlNets expect) and edges (white on black: depth jumps and
 *  creases), from a packed-depth and a normal render. GL rows run bottom-up; images top-down. */
export function mapsFrom(packed: Uint8Array, normals: Uint8Array, w: number, h: number, cam: { near: number; far: number; ortho?: boolean }) {
  const n = w * h, z = new Float32Array(n), { near: a, far: b } = cam
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const d = unpack(packed, ((h - 1 - y) * w + x) * 4)
    z[y * w + x] = d >= 0.9999 ? Infinity : cam.ortho ? a + d * (b - a) : (2 * a * b) / (b + a - (2 * d - 1) * (b - a))
  }
  const seen = z.filter(Number.isFinite).sort()
  const lo = seen[Math.floor(seen.length * 0.01)] ?? 0, hi = seen[Math.floor(seen.length * 0.99)] ?? 1
  const depth = new Uint8ClampedArray(n * 4), edges = new Uint8ClampedArray(n * 4)
  const nrm = (i: number, x: number, y: number) => { const j = ((h - 1 - y) * w + x) * 4 + i; return normals[j] / 127.5 - 1 }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, zi = z[i]
    const v = Number.isFinite(zi) ? 255 * (1 - Math.min(1, Math.max(0, (zi - lo) / (hi - lo || 1)))) : 0
    let edge = false
    for (const [dx, dy] of [[1, 0], [0, 1]]) {
      if (x + dx >= w || y + dy >= h) continue
      const zj = z[i + dx + dy * w]
      if (Number.isFinite(zi) !== Number.isFinite(zj)) edge = true // an outline against the sky
      else if (Number.isFinite(zi) && Math.abs(zi - zj) > 0.03 * Math.min(zi, zj)) edge = true // one thing in front of another
      else if (Number.isFinite(zi)) { // a crease: the surface turns by more than ~25°
        const dot = nrm(0, x, y) * nrm(0, x + dx, y + dy) + nrm(1, x, y) * nrm(1, x + dx, y + dy) + nrm(2, x, y) * nrm(2, x + dx, y + dy)
        if (dot < 0.9) edge = true
      }
    }
    depth.set([v, v, v, 255], i * 4)
    edges.set(edge ? [255, 255, 255, 255] : [0, 0, 0, 255], i * 4)
  }
  return { depth: new ImageData(depth, w, h), edges: new ImageData(edges, w, h) }
}

/** The current view's depth and edge maps, `long` pixels on its long side (a multiple of 8, which
 *  diffusion models want). Renders off screen: the view itself does not flicker. */
export function renderMaps(gl: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, long = 1024) {
  const { width: cw, height: ch } = gl.domElement
  const s = long / Math.max(cw, ch), w = Math.round((cw * s) / 8) * 8, h = Math.round((ch * s) / 8) * 8
  const rt = new THREE.WebGLRenderTarget(w, h)
  const restore = hideAllButModel(scene)
  const prev = { o: scene.overrideMaterial, bg: scene.background, fog: scene.fog, rt: gl.getRenderTarget(), c: gl.getClearColor(new THREE.Color()), a: gl.getClearAlpha() }
  const pass = (mat: THREE.Material, clear: number) => {
    scene.overrideMaterial = mat
    gl.setRenderTarget(rt)
    gl.setClearColor(clear, 1)
    gl.render(scene, camera)
    const buf = new Uint8Array(w * h * 4)
    gl.readRenderTargetPixels(rt, 0, 0, w, h, buf)
    mat.dispose()
    return buf
  }
  try {
    scene.background = null
    scene.fog = null
    const packed = pass(new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }), 0xffffff)
    const normals = pass(new THREE.MeshNormalMaterial(), 0x000000)
    const cam = camera as THREE.PerspectiveCamera
    return { ...mapsFrom(packed, normals, w, h, { near: cam.near, far: cam.far, ortho: (camera as THREE.OrthographicCamera).isOrthographicCamera }), size: [w, h] as [number, number] }
  } finally {
    scene.overrideMaterial = prev.o; scene.background = prev.bg; scene.fog = prev.fog
    gl.setRenderTarget(prev.rt); gl.setClearColor(prev.c, prev.a)
    restore()
    rt.dispose()
  }
}

export const toPNG = (img: ImageData): Promise<Blob> => {
  const c = document.createElement('canvas')
  c.width = img.width; c.height = img.height
  c.getContext('2d')!.putImageData(img, 0, 0)
  return new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error('PNG'))), 'image/png'))
}
