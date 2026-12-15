// Ballpark prices, in euros, for the catalogue pieces: mid-range high-street furniture in 2026, so
// a layout comes with an order of magnitude. Each piece's own price (set in the inspector) wins.
import type { DesignItem } from './types'

export const PRICES: Record<string, number> = {
  bed_single: 250, bed_double: 450, bed_queen: 600, bed_king: 800, nightstand: 80, wardrobe_2: 350, wardrobe_3: 550, dresser: 250,
  sofa_2: 600, sofa_3: 900, armchair: 350, coffee_table: 150, side_table: 60, tv_unit: 700, bookshelf: 120, taboret: 250, easel: 90, slat_partition: 180, rug: 200, rug_round: 120,
  plant: 50, floor_lamp: 90, mirror: 100, dining_table: 500, dining_table_round: 350, dining_chair: 80, sideboard: 400, vitrine: 450,
  kitchen_base: 150, kitchen_base_120: 250, kitchen_wall: 100, kitchen_wall_120: 170, sink_unit: 350, stove: 600, fridge: 700,
  island: 1200, washer: 450, bathtub: 500, shower: 700, toilet: 250, vanity: 400, towel_rad: 250, radiator: 200, desk: 200,
  office_chair: 180, garden_table: 200, planter: 60, boiler: 2500, shelving: 70, cot: 150, bunk_bed: 400, sofa_corner: 1300, pouf: 60,
  arc_lamp: 180, table_lamp: 45, desk_lamp: 40, lantern: 35, light_bar: 70, led_strip: 30, wall_sconce: 50, neon_sign: 120, pendant: 80, chandelier: 250, ceiling_spot: 25, track_spots: 90,
  monitor: 250, laptop: 900, pc_tower: 1200, printer: 150, pegboard: 40, server_rack: 600, speaker: 200, bean_bag: 80, fireplace: 1500, piano: 3000, guitar: 300, aquarium: 300,
  wall_art: 80, wall_clock: 30, curtain: 60, wall_shelf: 30, vase: 25, books: 30, cat_tree: 70, treadmill: 700, exercise_bike: 350, bicycle: 500, laundry_basket: 25, trash_bin: 30,
  microwave: 120, coffee_machine: 150, high_chair: 90,
  closet_fitted: 2500, shoe_tilt_3: 160, shoe_tilt_4: 150, tv_wall: 600, tv_bench: 130, game_console: 500, figurine: 30, headset_hook: 90, keyboard_set: 120,
  monitor_ultrawide: 450, monitor_portrait: 250, pc_hung: 1250, ai_rig: 400, sofa_l_right: 1400, sofa_l_left: 1400, sofa_l_right_bed: 1400, sofa_l_left_bed: 1400, media_wall: 1800, tv_wall_75: 1100, tv_floating: 250, console_dock: 470, game_organizer: 40, keyboard_wall: 100, controller_wall: 60, retro_console: 120, game_cartridges: 60, soundbar: 120, mic_arm: 100, stream_deck: 150, footrest: 35,
  console: 150, shoe_cabinet: 120, bench: 90, coat_rack: 60, bar_stool: 70, dishwasher: 450, oven_tower: 650, dryer: 400,
}

export const priceOf = (it: Pick<DesignItem, 'catalog' | 'price'>) => it.price ?? PRICES[it.catalog] ?? 0

export const euros = (n: number, lang: string) => new Intl.NumberFormat(lang === 'fr' ? 'fr-FR' : 'en-IE', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 }).format(n)
