// A small furnished bungalow for first-time visitors of the hosted app: something to walk through
// before drawing anything. 10 × 8 m, two bedrooms, a hall across the middle.
import type { Design, DesignItem, HousePlan, Opening, Room, Vec2, Wall } from './types'
import { blankPlan } from './blank'
import { t } from './i18n'

const W = (id: string, from: Vec2, to: Vec2, exterior = false): Wall => ({ id, from, to, thickness: exterior ? 0.3 : 0.1, exterior })
const door = (id: string, wall: string, offset: number, width = 0.83): Opening => ({ id, wall, type: 'door', offset, width, height: 2.04, sill: 0 })
const win = (id: string, wall: string, offset: number, width = 1.2, height = 1.15, sill = 0.95): Opening => ({ id, wall, type: 'window', offset, width, height, sill, exterior: true })
const room = (id: string, name: string, type: Room['type'], [x0, y0, x1, y1]: number[], floor: Room['floor'], wallColor: string): Room =>
  ({ id, name, type, polygon: [[x0, y0], [x1, y0], [x1, y1], [x0, y1]], floor, wallColor, ceiling: true })
const Q = Math.PI / 2

export function samplePlan(id: string, name: string): HousePlan {
  const plan = blankPlan(id, name, t('Rez-de-chaussée'))
  plan.footprint = { width: 10, depth: 8 }
  plan.roof.pitch = 0.6
  const l = plan.levels[0]
  l.walls = [
    W('wb', [0, 0], [10, 0], true), W('wr', [10, 0], [10, 8], true), W('wf', [0, 8], [10, 8], true), W('wl', [0, 0], [0, 8], true),
    W('c1', [0, 3.4], [10, 3.4]), W('c2', [0, 4.6], [10, 4.6]),
    W('p1', [4, 0], [4, 3.4]), W('p2', [6.2, 0], [6.2, 3.4]), W('p3', [6.2, 4.6], [6.2, 8]),
  ]
  l.openings = [
    { ...door('front', 'wl', 4, 0.9), exterior: true },
    door('d_bed1', 'c1', 3.2), door('d_bath', 'c1', 5.6, 0.73), door('d_bed2', 'c1', 7),
    door('d_living', 'c2', 3, 1.2), door('d_kitchen', 'c2', 8),
    win('w_bed1', 'wb', 2), win('w_bath', 'wb', 5.1, 0.6, 0.6, 1.4), win('w_bed2', 'wb', 8.1),
    { ...win('w_garden', 'wf', 4.2, 1.6, 2.15, 0), type: 'french' }, win('w_living', 'wf', 1.5, 1.4), win('w_kitchen', 'wf', 8.1), win('w_side', 'wr', 6.3, 1),
  ]
  l.rooms = [
    room('bed1', t('Chambre 1'), 'bedroom', [0, 0, 4, 3.4], 'parquet', '#e9e4dc'),
    room('bath', t('Salle de bain'), 'bathroom', [4, 0, 6.2, 3.4], 'tile_pattern', '#f2f2ee'),
    room('bed2', t('Chambre 2'), 'bedroom', [6.2, 0, 10, 3.4], 'parquet', '#dfe6e2'),
    room('hall', t('Couloir'), 'corridor', [0, 3.4, 10, 4.6], 'laminate', '#efeae2'),
    room('living', t('Séjour'), 'living', [0, 4.6, 6.2, 8], 'parquet', '#efeae2'),
    room('kitchen', t('Cuisine'), 'kitchen', [6.2, 4.6, 10, 8], 'tile', '#f4f1ea'),
  ]
  return plan
}

/** Placed by hand against the wall faces (exterior faces at 0.15, partitions at ±0.05). */
export function sampleDesign(levelId = 'rdc'): Design {
  const it = (n: number, catalog: string, x: number, z: number, rotationY = 0): DesignItem =>
    ({ id: `s${n}`, catalog, level: levelId, position: [x, 0, z], rotationY, scale: [1, 1, 1] })
  const items = [
    it(1, 'bed_double', 2, 1.15), it(2, 'nightstand', 1, 0.35), it(3, 'nightstand', 3, 0.35), it(4, 'wardrobe_2', 0.45, 2.6, Q),
    it(5, 'bathtub', 5.1, 0.525), it(6, 'vanity', 5.9, 2, -Q), it(7, 'toilet', 4.375, 2.2, Q),
    it(8, 'bed_single', 8.85, 1.2, -Q), it(9, 'desk', 7.1, 0.5), it(10, 'office_chair', 7.1, 1.15, Math.PI),
    it(11, 'sofa_3', 0.625, 6.3, Q), it(12, 'rug', 2.2, 6.3, Q), it(13, 'coffee_table', 1.8, 6.3, Q), it(14, 'tv_unit', 5.925, 6.3, -Q), it(15, 'plant', 5.8, 7.5),
    it(16, 'fridge', 9.525, 4.95, -Q), it(17, 'kitchen_base', 9.55, 5.55, -Q), it(18, 'sink_unit', 9.55, 6.25, -Q), it(19, 'stove', 9.55, 6.95, -Q), it(20, 'kitchen_base', 9.55, 7.55, -Q),
    it(21, 'dining_table_round', 7.6, 6.6), it(22, 'dining_chair', 6.85, 6.6, Q), it(23, 'dining_chair', 8.35, 6.6, -Q), it(24, 'dining_chair', 7.6, 5.85), it(25, 'dining_chair', 7.6, 7.35, Math.PI),
  ]
  return { version: 2, items, rooms: {}, scenes: {}, walls: {}, addedWalls: [], openings: {}, addedOpenings: [] }
}
