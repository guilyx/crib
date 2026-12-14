import { describe, expect, it } from 'vitest'
import { BoxGeometry, Mesh, MeshStandardMaterial, Scene } from 'three'
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js'
import { inMetres, measure } from './models'

/** A .glb holding one box of the given size, the way a shop's model would arrive. */
async function boxGLB(w: number, h: number, d: number): Promise<ArrayBuffer> {
  const scene = new Scene()
  scene.add(new Mesh(new BoxGeometry(w, h, d), new MeshStandardMaterial()))
  return new GLTFExporter().parseAsync(scene, { binary: true }) as Promise<ArrayBuffer>
}

describe('imported models', () => {
  it('reads metres, centimetres and millimetres as metres', () => {
    expect(inMetres([0.8, 0.9, 0.6])).toEqual([0.8, 0.9, 0.6])
    expect(inMetres([220, 80, 95])).toEqual([2.2, 0.8, 0.95]) // a sofa from a centimetre tool
    expect(inMetres([1400, 750, 700])).toEqual([1.4, 0.75, 0.7]) // a desk in millimetres
    expect(inMetres([12, 3, 9])).toEqual([12, 3, 9]) // a whole floor in metres stays as it is
  })

  it('measures a .glb', async () => {
    expect(await measure(await boxGLB(0.5, 0.9, 0.45))).toEqual([0.5, 0.9, 0.45])
  })

  it('carries node transforms: a turned, scaled, moved model', async () => {
    const scene = new Scene()
    const box = new Mesh(new BoxGeometry(2, 1, 0.5), new MeshStandardMaterial())
    box.rotation.y = Math.PI / 2 // its 2 m side now runs along z
    box.scale.set(0.5, 1, 1)
    box.position.set(3, 0, 0)
    scene.add(box)
    const glb = await new GLTFExporter().parseAsync(scene, { binary: true }) as ArrayBuffer
    expect(await measure(glb)).toEqual([0.5, 1, 1])
  })

  it('refuses a file that is not a model', async () => {
    await expect(measure(new TextEncoder().encode('<html>').buffer as ArrayBuffer)).rejects.toThrow()
  })
})
