import { beforeAll, describe, expect, it } from 'vitest'
import { setLang } from '../lib/i18n'
import { memory } from './projects'
import { flat, setup } from './testkit'

beforeAll(() => setLang('en'))
const byId = (list: any[], id: string) => list.find((x) => x.id === id)

describe('projects', () => {
  it('renames, copies and deletes projects', async () => {
    const s = setup(), f = await flat(s)
    await s.ok('rename_project', { project: f.project, name: 'Our flat' })
    expect((await s.ok('get_project', { project: f.project })).name).toBe('Our flat')
    const { project: copy } = await s.ok('create_project', { name: 'Variant', copy_from: f.project })
    await s.ok('remove', { project: copy, ids: [f.kitchen] })
    expect((await s.ok('get_project', { project: copy })).rooms.map((r: any) => r.name)).toEqual(['Living room'])
    expect((await s.ok('get_project', { project: f.project })).rooms).toHaveLength(2) // the original is untouched
    await s.ok('delete_project', { project: copy })
    expect((await s.ok('list_projects')).projects.map((p: any) => [p.id, p.name])).toEqual([[f.project, 'Our flat']])
    expect(await s.no('get_project', { project: copy })).toMatch(/no such project/)
  })
})

describe('walls', () => {
  it('draws a wall on its own', async () => {
    const s = setup(), f = await flat(s)
    const { wall } = await s.ok('add_wall', { project: f.project, from: [0, 6], to: [4, 6], height: 1.1 })
    expect(byId((await s.ok('get_project', { project: f.project })).walls, wall)).toMatchObject({ length: 4, thickness: 0.1, exterior: false, height: 1.1 })
    expect(await s.no('add_wall', { project: f.project, from: [1, 1], to: [1, 1.05] })).toMatch(/less than 10 cm/)
  })

  it('moves a wall, and the rooms and walls that meet it follow', async () => {
    const s = setup(), f = await flat(s)
    const shared = (await s.ok('get_project', { project: f.project })).walls.find((w: any) => !w.exterior)
    await s.ok('update_wall', { project: f.project, wall: shared.id, from: [6, 0], to: [6, 4], thickness: 0.15 })
    const p = await s.ok('get_project', { project: f.project })
    expect(p.rooms.map((r: any) => r.area)).toEqual([24, 8])
    expect(byId(p.walls, shared.id)).toMatchObject({ from: [6, 0], to: [6, 4], thickness: 0.15 })
    expect(p.walls.filter((w: any) => w.exterior).map((w: any) => w.length).sort()).toEqual([2, 2, 4, 4, 6, 6])
    expect(await s.no('update_wall', { project: f.project, wall: 'w_nope', thickness: 0.2 })).toMatch(/no wall w_nope/)
    expect(await s.no('update_wall', { project: f.project, wall: shared.id, to: [6, 0.05] })).toMatch(/less than 10 cm/)
  })
})

describe('doors and windows', () => {
  it('slides, resizes and changes one, within its wall and clear of the others', async () => {
    const s = setup(), f = await flat(s)
    const door = await s.ok('add_opening', { project: f.project, room: 'Kitchen', side: 'west' })
    await s.ok('update_opening', { project: f.project, id: door.opening, position: 0.25, width: 0.9 })
    let o = byId((await s.ok('get_project', { project: f.project })).openings, door.opening)
    expect(o).toMatchObject({ at: [5, 1], position: 0.25, width: 0.9, height: 2.04 })
    await s.ok('update_opening', { project: f.project, id: door.opening, type: 'french' })
    o = byId((await s.ok('get_project', { project: f.project })).openings, door.opening)
    expect(o).toMatchObject({ type: 'french', height: 2.15, sill: 0, width: 0.9 })
    await s.ok('update_opening', { project: f.project, id: door.opening, position: 0 })
    expect(byId((await s.ok('get_project', { project: f.project })).openings, door.opening).at).toEqual([5, 0.45]) // kept inside the wall
    await s.ok('add_opening', { project: f.project, room: 'Kitchen', side: 'west', position: 0.8 })
    expect(await s.no('update_opening', { project: f.project, id: door.opening, position: 0.75 })).toMatch(/overlap door/)
    expect(await s.no('update_opening', { project: f.project, id: door.opening, width: 5 })).toMatch(/4 m long: too short/)
    expect(await s.no('update_opening', { project: f.project, id: 'o_nope' })).toMatch(/no door or window/)
  })
})

describe('rooms', () => {
  it('reshapes a room: walls only it used follow, shared ones stay', async () => {
    const s = setup(), f = await flat(s)
    await s.ok('add_opening', { project: f.project, room: 'Kitchen', side: 'east', type: 'window' })
    const r = await s.ok('update_room', { project: f.project, room: 'Kitchen', x: 5, y: 0, width: 4, depth: 4 })
    expect(r.walls).toHaveLength(3)
    expect(r.lostOpenings).toBe(1)
    const p = await s.ok('get_project', { project: f.project })
    expect(p.rooms.map((x: any) => x.area)).toEqual([20, 16])
    expect(p.walls).toHaveLength(9)
    expect(p.walls.some((w: any) => w.from[0] === 8 && w.to[0] === 8)).toBe(false) // the old east wall went
    expect(p.walls.filter((w: any) => !w.exterior)).toHaveLength(1)
    expect(await s.no('update_room', { project: f.project, room: 'Kitchen', x: 1 })).toMatch(/needs x, y, width and depth/)
  })

  it('moves a room with its walls, windows and furniture', async () => {
    const s = setup(), f = await flat(s)
    await s.ok('add_room', { project: f.project, name: 'Bedroom', x: 0, y: 10, width: 4, depth: 3 })
    const win = await s.ok('add_opening', { project: f.project, room: 'Bedroom', side: 'south', type: 'window' })
    const { placed: [bed] } = await s.ok('place_furniture', { project: f.project, piece: 'bed_double', room: 'Bedroom' })
    const r = await s.ok('update_room', { project: f.project, room: 'Bedroom', dx: 2, dy: -1 })
    expect(r).toMatchObject({ walls: [], lostOpenings: 0 })
    const p = await s.ok('get_project', { project: f.project })
    expect(p.rooms[2].bounds).toEqual({ x: 2, y: 9, width: 4, depth: 3 })
    expect(byId(p.openings, win.opening).at).toEqual([4, 12])
    expect(byId(p.furniture, bed.id)).toMatchObject({ x: bed.x + 2, y: bed.y - 1, room: 'Bedroom' })
    expect(p.walls).toHaveLength(11)
    expect(p.walls.filter((w: any) => w.from[1] >= 9).every((w: any) => w.exterior)).toBe(true)
  })
})

describe('levels and stairs', () => {
  it('changes a level and the ones above follow; a stair cuts the floor above', async () => {
    const store = memory(), s = setup(store), f = await flat(s)
    const { level } = await s.ok('add_level', { project: f.project, name: 'First floor' })
    await s.ok('update_level', { project: f.project, level: 'Ground floor', height: 3, name: 'Street level' })
    const p = await s.ok('get_project', { project: f.project })
    expect(p.levels.map((l: any) => [l.name, l.elevation, l.height])).toEqual([['Street level', 0, 3], ['First floor', 3.2, 2.5]])
    const st = await s.ok('add_stair', { project: f.project, from: [1, 0.5], to: [1, 3.5] })
    expect(st.steps).toBe(18)
    expect((await s.ok('get_project', { project: f.project })).stairs).toEqual([{ id: st.stair, from: [1, 0.5], to: [1, 3.5], width: 0.9, steps: 18 }])
    expect(store.docs[f.project].plan.levels[1].floorHoles).toHaveLength(1)
    await s.ok('remove', { project: f.project, ids: [st.stair] })
    expect(store.docs[f.project].plan.levels[1].floorHoles).toHaveLength(0)
    expect(await s.no('add_stair', { project: f.project, from: [1, 1], to: [1, 1.2] })).toMatch(/too short/)
    // a level goes with its furniture
    await s.ok('add_room', { project: f.project, level, name: 'Bedroom', x: 0, y: 0, width: 4, depth: 4 })
    await s.ok('furnish', { project: f.project, level })
    await s.ok('remove', { project: f.project, ids: [level] })
    expect(store.docs[f.project].design.items).toEqual([])
    expect(await s.no('remove', { project: f.project, ids: [p.levels[0].id] })).toMatch(/at least one level/)
  })
})

describe('furniture', () => {
  it('resizes, recolours, names, prices and backs a piece against a wall', async () => {
    const s = setup(), f = await flat(s)
    const { placed: [t] } = await s.ok('place_furniture', { project: f.project, piece: 'dining_table', room: 'Living room' })
    const r = await s.ok('update_furniture', { project: f.project, id: t.id, depth: 1.2, height: 0.8, color: '#8a6f55', name: 'Oak table', price: 450, link: 'https://example.com/t' })
    expect(r.piece).toMatchObject({ name: 'Oak table', color: '#8a6f55' })
    expect(r.piece.size.slice(1)).toEqual([0.8, 1.2])
    const p = await s.ok('get_project', { project: f.project })
    expect(p.budget).toBe(450)
    const back = await s.ok('update_furniture', { project: f.project, id: t.id, x: 2.5, y: 1.2, against_wall: true })
    expect(back.piece.y).toBeLessThan(1.2)
    expect(back.piece.rotation).toBe(0)
    expect(await s.no('update_furniture', { project: f.project, id: t.id, color: 'oak' })).toMatch(/#8a6f55/)
    expect(await s.no('update_furniture', { project: f.project, id: t.id, link: 'javascript:alert(1)' })).toMatch(/web address/)
  })

  it('duplicates pieces beside them or onto another level, and takes one upstairs', async () => {
    const s = setup(), f = await flat(s)
    const { placed: [chair] } = await s.ok('place_furniture', { project: f.project, piece: 'armchair', room: 'Living room' })
    const { placed: [copy] } = await s.ok('duplicate_furniture', { project: f.project, ids: [chair.id] })
    expect([copy.x, copy.y]).toEqual([chair.x + 0.6, chair.y + 0.6])
    const { level } = await s.ok('add_level', { project: f.project, name: 'First floor' })
    const { placed: [up] } = await s.ok('duplicate_furniture', { project: f.project, ids: [chair.id], level: 'First floor' })
    await s.ok('update_furniture', { project: f.project, id: copy.id, level })
    const above = await s.ok('get_project', { project: f.project, level })
    expect(above.furniture.map((x: any) => [x.id, x.x, x.y])).toEqual([[copy.id, copy.x, copy.y], [up.id, chair.x, chair.y]])
    expect((await s.ok('get_project', { project: f.project })).furniture.map((x: any) => x.id)).toEqual([chair.id])
    expect(await s.no('duplicate_furniture', { project: f.project, ids: ['ghost'] })).toMatch(/no piece ghost/)
  })
})

describe('redo', () => {
  it('puts back what undo took back, until something new is done', async () => {
    const s = setup(), f = await flat(s)
    await s.ok('apply_style', { project: f.project, style: 'sage' })
    await s.ok('undo', { project: f.project })
    expect((await s.ok('redo', { project: f.project })).redone).toBe(true)
    expect((await s.ok('get_project', { project: f.project })).rooms[0].wallColor).toBe('#cdd8c4')
    expect((await s.ok('redo', { project: f.project })).redone).toBe(false)
    await s.ok('undo', { project: f.project })
    await s.ok('rename_project', { project: f.project, name: 'Something new' })
    expect((await s.ok('redo', { project: f.project })).redone).toBe(false)
  })
})
