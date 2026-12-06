// A new project: one empty level on a bare site, the same as the server's (backend _blank_plan).
import type { HousePlan } from './types'

export function blankPlan(id: string, name: string, levelName = 'Rez-de-chaussée'): HousePlan {
  return {
    id, name, units: 'm',
    footprint: { width: 12, depth: 9 },
    site: { groundZ: -0.2, drivewayZ: -0.2, driveway: [], lot: [[-8, -8], [24, -8], [24, 20], [-8, 20]] },
    levels: [{ id: 'rdc', name: levelName, elevation: 0, height: 2.5, slab: 0.2, rooms: [], walls: [], openings: [], stairs: [], floorHoles: [] }],
    roof: { type: 'gable', ridgeAxis: 'x', pitch: 0, eave: 2.7, overhang: 0.3, chimneys: [] },
    photos: {}, drawings: [],
  }
}
