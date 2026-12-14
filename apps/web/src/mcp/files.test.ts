import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { setLang } from '../lib/i18n'
import type { Level } from '../lib/types'
import { memory, type Question } from './projects'
import { flat, setup } from './testkit'

beforeAll(() => setLang('en'))
const b64 = (b: Uint8Array) => Buffer.from(b).toString('base64')
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13])

/** A .glb with no geometry data, only the bounds glTF requires: what measuring reads. */
function glb(min: number[], max: number[]) {
  const json = new TextEncoder().encode(JSON.stringify({
    asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }], accessors: [{ componentType: 5126, count: 8, type: 'VEC3', min, max }],
  }))
  const pad = (4 - (json.length % 4)) % 4, out = new Uint8Array(20 + json.length + pad).fill(0x20), v = new DataView(out.buffer)
  v.setUint32(0, 0x46546c67, true); v.setUint32(4, 2, true); v.setUint32(8, out.length, true)
  v.setUint32(12, json.length + pad, true); v.setUint32(16, 0x4e4f534a, true)
  out.set(json, 20)
  return out
}

/** What the server reads off a 10 × 8 m plan drawn at 1 cm a pixel, at scale `mpp`: two rooms, a
 *  wall between them with a door. */
function traced(mpp: number): Pick<Level, 'walls' | 'rooms' | 'openings'> {
  const k = mpp / 0.01, p = (x: number, y: number): [number, number] => [x * k, y * k]
  const wall = (id: string, a: [number, number], b: [number, number], exterior = true) => ({ id, from: p(...a), to: p(...b), thickness: 0.2, exterior })
  const room = (id: string, poly: [number, number][]) => ({ id, name: id, type: 'living' as const, polygon: poly.map(([x, y]) => p(x, y)), floor: 'parquet' as const, wallColor: '#efeae2', ceiling: true })
  return {
    walls: [wall('n', [0, 0], [10, 0]), wall('e', [10, 0], [10, 8]), wall('s', [10, 8], [0, 8]), wall('w', [0, 8], [0, 0]), wall('m', [6, 0], [6, 8], false)],
    rooms: [room('a', [[0, 0], [6, 0], [6, 8], [0, 8]]), room('b', [[6, 0], [10, 0], [10, 8], [6, 8]])],
    openings: [{ id: 'd', wall: 'm', type: 'door', offset: 4 * k, width: 0.83, height: 2.04, sill: 0 }],
  }
}

describe('files', () => {
  it('imports an exported project, from data or from a path', async () => {
    const s = setup(), f = await flat(s)
    const text = (await s.call('export', { project: f.project, format: 'json' })).content[1].resource!.text!
    const a = await s.ok('import_project', { data: text, name: 'Copy' })
    expect((await s.ok('get_project', { project: a.project })).rooms).toHaveLength(2)
    const dir = mkdtempSync(join(tmpdir(), 'crib-')), path = join(dir, 'flat.json')
    writeFileSync(path, text)
    const b = await s.ok('import_project', { path })
    expect((await s.ok('get_project', { project: b.project })).name).toBe('Test flat')
    writeFileSync(join(dir, 'notes.txt'), text)
    expect(await s.no('import_project', { path: join(dir, 'notes.txt') })).toMatch(/not a .json file/)
    expect(await s.no('import_project', { data: '{"hello": 1}' })).toMatch(/not a crib project/)
  })

  it('imports a 3D model, places it, and removes it with its pieces', async () => {
    const store = memory(), s = setup(store), f = await flat(s)
    const m = await s.ok('import_model', { project: f.project, data: b64(glb([-0.4, 0, -0.3], [0.4, 0.9, 0.3])), name: 'My armchair' })
    expect(m.size).toEqual([0.8, 0.9, 0.6])
    expect(Object.keys(store.files)).toEqual([expect.stringMatching(new RegExp(`^${f.project}/models/\\w+\\.glb$`))])
    const { placed } = await s.ok('place_furniture', { project: f.project, piece: m.piece, room: 'Living room' })
    expect(placed[0]).toMatchObject({ piece: m.piece, name: 'My armchair', size: [0.8, 0.9, 0.6] })
    expect((await s.ok('get_project', { project: f.project })).models).toEqual([{ piece: m.piece, name: 'My armchair', size: [0.8, 0.9, 0.6] }])
    await s.ok('remove', { project: f.project, ids: [m.piece] })
    const p = await s.ok('get_project', { project: f.project })
    expect([p.models, p.furniture]).toEqual([[], []])
  })

  it('reads only the kind of file asked for', async () => {
    const s = setup(), f = await flat(s)
    const dir = mkdtempSync(join(tmpdir(), 'crib-'))
    writeFileSync(join(dir, 'plan.png'), PNG)
    writeFileSync(join(dir, 'secret.glb'), 'not a model at all')
    expect(await s.no('import_model', { project: f.project, path: join(dir, 'plan.png') })).toMatch(/is not a .glb file/)
    expect(await s.no('import_model', { project: f.project, path: join(dir, 'secret.glb') })).toMatch(/is not a .glb file/)
    expect(await s.no('import_model', { project: f.project, path: join(dir, 'nothing.glb') })).toMatch(/no file at/)
    expect(await s.no('import_model', { project: f.project, data: b64(new TextEncoder().encode('hello')) })).toMatch(/not a .glb file/)
    expect(await s.no('import_model', { project: f.project })).toMatch(/give a .glb file/)
  })
})

describe('tracing a floor plan', () => {
  it('lays a level out from an image, at the real width', async () => {
    const store = memory({}, { trace: traced }), s = setup(store)
    const { project } = await s.ok('create_project', { name: 'From a plan' })
    const r = await s.ok('trace_plan', { project, data: b64(PNG), building_width: 12 })
    expect(r.metresPerPixel).toBeCloseTo(0.012)
    expect(r).toMatchObject({ walls: 5, openings: 1 })
    expect(r.rooms).toHaveLength(2)
    expect(r.rooms.every((x: any) => x.name !== x.id)).toBe(true) // named in words, from their guessed type
    const p = await s.ok('get_project', { project })
    expect(Math.max(...p.walls.map((w: any) => w.to[0]))).toBe(12)
    expect(p.openings).toHaveLength(1)
    const [drawing] = store.docs[project].plan.drawings
    expect(drawing.transform?.scale).toBeCloseTo(0.012)
    expect(drawing.file).toMatch(/^plans\/plan-\w+\.png$/)
    await s.ok('undo', { project })
    expect((await s.ok('get_project', { project })).rooms).toEqual([])
  })

  it('says when it had to guess the scale, and refuses what is not an image', async () => {
    const s = setup(memory({}, { trace: traced })), { project } = await s.ok('create_project', { name: 'P' })
    expect((await s.call('trace_plan', { project, data: b64(PNG) })).content[0].text).toMatch(/1 pixel = 1 cm/)
    expect(await s.no('trace_plan', { project, data: b64(glb([0, 0, 0], [1, 1, 1])) })).toMatch(/not a png, jpg, webp or gif/)
    const none = setup(memory({}, { trace: () => ({ walls: [], rooms: [], openings: [] }) })), q = await none.ok('create_project', { name: 'Q' })
    expect(await none.no('trace_plan', { project: q.project, data: b64(PNG) })).toMatch(/no walls found/)
  })
})

describe('seeing the project', () => {
  it('asks a browser for pictures and 3D files', async () => {
    const asked: Question[] = []
    const s = setup(memory({}, { tab: (q) => { asked.push(q); return { mimeType: q.what === 'glb' ? 'model/gltf-binary' : 'image/jpeg', data: 'AAAA' } } }))
    const f = await flat(s)
    const plan = await s.call('snapshot', { project: f.project })
    expect(plan.content[1]).toEqual({ type: 'image', mimeType: 'image/jpeg', data: 'AAAA' })
    const render = await s.call('snapshot', { project: f.project, view: 'render', samples: 32 })
    expect(render.content[0].text).toMatch(/render/)
    expect(asked.map((q) => [q.what, q.samples])).toEqual([['plan', undefined], ['render', 32]])
    expect(asked[0].level).toBe((await s.ok('get_project', { project: f.project })).level)
    const model = await s.call('export', { project: f.project, format: 'glb' })
    expect(model.content[1].resource).toEqual({ uri: `crib://projects/${f.project}/${f.project}.glb`, mimeType: 'model/gltf-binary', blob: 'AAAA' })
    expect((await s.call('export', { project: f.project, format: 'png' })).content[1].resource!.uri).toMatch(/\.jpg$/)
  })

  it('without a browser: the plan as a drawing, and where to open crib', async () => {
    const s = setup(), f = await flat(s)
    const plan = await s.call('snapshot', { project: f.project })
    expect(plan.isError).toBeFalsy()
    expect(plan.content[0].text).toMatch(new RegExp(`open http://localhost:8787/\\?house=${f.project}`))
    expect(plan.content[1].resource).toMatchObject({ mimeType: 'image/svg+xml', text: expect.stringMatching(/^<svg/) })
    expect(await s.no('snapshot', { project: f.project, view: 'view' })).toMatch(/no browser has this project open/)
    expect(await s.no('export', { project: f.project, format: 'usdz' })).toMatch(/no browser has this project open/)
  })

  it('exports a printable sheet', async () => {
    const s = setup(), f = await flat(s)
    const r = (await s.call('export', { project: f.project, format: 'sheet' })).content[1].resource!
    expect(r).toMatchObject({ uri: `crib://projects/${f.project}/${f.project}.html`, mimeType: 'text/html' })
    expect(r.text).toMatch(/^<!doctype html>[\s\S]*<svg/)
  })
})

describe('resources and prompts', () => {
  it('lists and reads projects, plans and the catalogue', async () => {
    const s = setup(), f = await flat(s)
    const { resources } = (await s.rpc('resources/list')).result
    expect(resources.map((r: any) => r.uri)).toEqual(['crib://catalog', `crib://projects/${f.project}`])
    expect((await s.rpc('resources/templates/list')).result.resourceTemplates.map((t: any) => t.uriTemplate))
      .toEqual(['crib://projects/{project}', 'crib://projects/{project}/{level}.svg'])
    const read = async (uri: string) => (await s.rpc('resources/read', { uri })).result.contents[0]
    const project = JSON.parse((await read(`crib://projects/${f.project}`)).text)
    expect(project.levels[0].rooms.map((r: any) => r.name)).toEqual(['Living room', 'Kitchen'])
    expect((await read(`crib://projects/${f.project}/Ground floor.svg`)).text).toMatch(/^<svg/)
    expect(JSON.parse((await read('crib://catalog')).text).pieces.length).toBeGreaterThan(50)
    for (const uri of ['crib://projects/nope', `crib://projects/${f.project}/attic.svg`, 'https://example.com']) {
      expect((await s.rpc('resources/read', { uri })).error.code, uri).toBe(-32002)
    }
  })

  it('gives briefs to start from', async () => {
    const s = setup()
    const { prompts } = (await s.rpc('prompts/list')).result
    expect(prompts.map((p: any) => p.name)).toEqual(['design_home', 'trace_floor_plan', 'furnish_room'])
    expect(prompts[0].arguments).toEqual([expect.objectContaining({ name: 'brief', required: true })])
    const r = (await s.rpc('prompts/get', { name: 'design_home', arguments: { brief: 'A two-bedroom flat for a couple who cook' } })).result
    expect(r.messages[0]).toMatchObject({ role: 'user', content: { type: 'text', text: expect.stringContaining('who cook') } })
    expect(r.messages[0].content.text).toMatch(/get_project[\s\S]*snapshot/)
    expect((await s.rpc('prompts/get', { name: 'design_home' })).error).toMatchObject({ code: -32602, message: 'missing argument brief' })
    expect((await s.rpc('prompts/get', { name: 'nope' })).error.code).toBe(-32602)
  })
})
