// Parametric furniture catalog. Every item is built from boxes/cylinders so it renders instantly
// with no downloads; sizes are real-world metres. Origin: floor level, centre of footprint.
/** What the surface is made of. Drives the PBR material, which is most of what makes a render
 *  read as a photograph rather than a diagram. */
export type Material = 'fabric' | 'wood' | 'metal' | 'ceramic' | 'glass' | 'screen' | 'gloss' | 'matte' | 'plant'

export type Part = {
  kind: 'box' | 'cyl'
  mat?: Material
  pos: [number, number, number] // centre, relative to origin (x right, y up, z towards viewer)
  size: [number, number, number] // box: w,h,d ; cyl: radiusX, height, radiusZ
  color?: string
  tint?: boolean // takes the item colour
  rough?: number
}
export type Category = 'Chambre' | 'Salon' | 'Salle à manger' | 'Cuisine' | 'Salle de bain' | 'Rangement' | 'Bureau' | 'Déco' | 'Luminaires' | 'Extérieur' | 'Technique' | 'Mes modèles'
export interface CatalogEntry {
  id: string
  name: string
  category: Category
  size: [number, number, number] // w,h,d footprint for placement/snapping
  color: string
  parts: Part[]
  /** a lamp: the part that glows (its shade, tube or bulb), and how strong it is next to a floor lamp (1) */
  light?: { glow: Part; power: number }
  /** one of several forms of the same piece (a sofa with its chaise left or right, opened into a bed or not): the inspector switches between them */
  family?: { group: string; side: 'left' | 'right'; bed: boolean }
  /** hangs from the ceiling: drawn for a 2.5 m room and stretched to the room it is put in */
  hang?: boolean
  /** an imported model (project-relative .glb), drawn instead of the parts once it has loaded */
  glb?: string
}

const box = (pos: Part['pos'], size: Part['size'], opts: Partial<Part> = {}): Part => ({ kind: 'box', pos, size, ...opts })
const cyl = (pos: Part['pos'], size: Part['size'], opts: Partial<Part> = {}): Part => ({ kind: 'cyl', pos, size, ...opts })
const legs = (w: number, d: number, h: number, r = 0.03, color = '#3a2a1a', mat: Material = 'wood'): Part[] =>
  [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([sx, sz]) => cyl([sx * (w / 2 - r * 1.5), h / 2, sz * (d / 2 - r * 1.5)], [r, h, r], { color, mat }))

function bed(id: string, name: string, w: number, l: number): CatalogEntry {
  return {
    id, name, category: 'Chambre', size: [w, 0.95, l], color: '#c9d3e3',
    parts: [
      box([0, 0.15, 0], [w, 0.3, l], { color: '#5b4633', mat: 'wood' }),                 // frame
      box([0, 0.4, 0.05], [w - 0.06, 0.2, l - 0.1], { tint: true, rough: 1, mat: 'fabric' }),  // mattress/duvet
      box([0, 0.6, -l / 2 + 0.05], [w, 0.7, 0.08], { color: '#5b4633', mat: 'wood' }),   // headboard
      ...(w > 1.2
        ? [box([-w / 4, 0.55, -l / 2 + 0.35], [w / 2 - 0.15, 0.12, 0.45], { color: '#f4f4f4', mat: 'fabric' }), box([w / 4, 0.55, -l / 2 + 0.35], [w / 2 - 0.15, 0.12, 0.45], { color: '#f4f4f4', mat: 'fabric' })]
        : [box([0, 0.55, -l / 2 + 0.35], [w - 0.3, 0.12, 0.45], { color: '#f4f4f4', mat: 'fabric' })]),
    ],
  }
}

function sofa(id: string, name: string, w: number, seats: number): CatalogEntry {
  const parts: Part[] = [
    box([0, 0.2, 0.05], [w, 0.4, 0.85], { tint: true, mat: 'fabric' }),
    box([0, 0.55, -0.35], [w, 0.5, 0.25], { tint: true, mat: 'fabric' }),
    box([-w / 2 + 0.1, 0.4, 0.05], [0.2, 0.3, 0.85], { tint: true, mat: 'fabric' }),
    box([w / 2 - 0.1, 0.4, 0.05], [0.2, 0.3, 0.85], { tint: true, mat: 'fabric' }),
  ]
  for (let i = 0; i < seats; i++) {
    const sw = (w - 0.4) / seats
    parts.push(box([-w / 2 + 0.2 + sw * (i + 0.5), 0.46, 0.12], [sw - 0.04, 0.12, 0.6], { tint: true, rough: 1, mat: 'fabric' }))
  }
  return { id, name, category: 'Salon', size: [w, 0.8, 0.95], color: '#3e4a5c', parts }
}

/** An L-shaped sofa bed, 2.6 m along the wall and 1.65 m deep at the chaise. `side` is where the
 *  chaise is as you face the sofa. Opened, the pull-out fills the inside of the L: one flat bed. */
function lsofa(side: 'left' | 'right', bed: boolean): CatalogEntry {
  const s = side === 'left' ? -1 : 1, cushion = { tint: true, rough: 1, mat: 'fabric' as const }
  const parts: Part[] = [
    box([0, 0.21, -0.24], [2.6, 0.42, 0.73], { tint: true, mat: 'fabric' }),               // seat, along the wall
    box([s * 0.85, 0.21, 0.475], [0.9, 0.42, 0.7], { tint: true, mat: 'fabric' }),         // chaise
    box([0, 0.6, -0.715], [2.6, 0.5, 0.22], { tint: true, mat: 'fabric' }),                // back
    box([-s * 1.21, 0.5, -0.24], [0.18, 0.2, 0.73], { tint: true, mat: 'fabric' }),        // arm, away from the chaise
  ]
  if (bed) parts.push(
    box([-s * 0.45, 0.21, 0.475], [1.7, 0.42, 0.7], { tint: true, mat: 'fabric' }),        // the pull-out
    box([-s * 0.04, 0.46, 0.12], [2.3, 0.08, 1.4], { color: '#f1ede4', rough: 1, mat: 'fabric' }), // mattress topper
    box([-s * 0.04, 0.52, 0.42], [2.3, 0.05, 0.8], { color: '#c9d3e3', rough: 1, mat: 'fabric' }), // duvet
    box([-0.55 - s * 0.04, 0.55, -0.4], [0.6, 0.1, 0.36], { color: '#f4f4f4', mat: 'fabric' }), box([0.55 - s * 0.04, 0.55, -0.4], [0.6, 0.1, 0.36], { color: '#f4f4f4', mat: 'fabric' }))
  else parts.push(
    ...[-0.81, 0, 0.81].map((x) => box([x - s * 0.04, 0.47, -0.2], [0.77, 0.1, 0.62], cushion)), box([s * 0.85, 0.47, 0.5], [0.8, 0.1, 0.62], cushion),
    ...[-0.81, 0, 0.81].map((x) => box([x - s * 0.04, 0.68, -0.54], [0.74, 0.34, 0.14], cushion)))
  return { id: `sofa_l_${side}${bed ? '_bed' : ''}`, name: bed ? 'Canapé d’angle convertible, ouvert' : 'Canapé d’angle convertible', category: 'Salon', size: [2.6, 0.85, 1.65], color: '#3e4a5c', parts, family: { group: 'sofa_l', side, bed } }
}

function cabinet(id: string, name: string, category: Category, w: number, h: number, d: number, color: string, doors = 2): CatalogEntry {
  const parts: Part[] = [box([0, h / 2, 0], [w, h, d], { tint: true, mat: 'wood' })]
  for (let i = 0; i < doors; i++) {
    const dw = w / doors
    parts.push(box([-w / 2 + dw * (i + 0.5), h / 2, d / 2 + 0.005], [dw - 0.03, h - 0.06, 0.01], { color: 'rgba(0,0,0,0.15)' }))
    parts.push(cyl([-w / 2 + dw * (i + 0.5) + (i % 2 ? -1 : 1) * (dw / 2 - 0.06), h * 0.55, d / 2 + 0.02], [0.01, 0.1, 0.01], { color: '#c0c0c0', mat: 'metal' }))
  }
  return { id, name, category, size: [w, h, d], color, parts }
}

function table(id: string, name: string, category: Category, w: number, d: number, h: number, color: string, round = false): CatalogEntry {
  const top = round ? cyl([0, h - 0.02, 0], [w / 2, 0.04, d / 2], { tint: true, mat: 'wood' }) : box([0, h - 0.02, 0], [w, 0.04, d], { tint: true, mat: 'wood' })
  return { id, name, category, size: [w, h, d], color, parts: [top, ...(round ? [cyl([0, (h - 0.04) / 2, 0], [0.06, h - 0.04, 0.06], { color: '#3a2a1a', mat: 'wood' })] : legs(w, d, h - 0.04))] }
}

function chair(id: string, name: string, category: Category, color: string, w = 0.45): CatalogEntry {
  return {
    id, name, category, size: [w, 0.9, w], color,
    parts: [box([0, 0.45, 0], [w, 0.04, w], { tint: true, mat: 'wood' }), box([0, 0.7, -w / 2 + 0.02], [w, 0.45, 0.04], { tint: true, mat: 'wood' }), ...legs(w, w, 0.43, 0.02, '#3a2a1a', 'metal')],
  }
}

export const CATALOG_LIST: CatalogEntry[] = [
  // Chambre
  bed('bed_single', 'Lit simple 90', 0.9, 2.0),
  bed('bed_double', 'Lit double 140', 1.4, 2.0),
  bed('bed_queen', 'Lit queen 160', 1.6, 2.0),
  bed('bed_king', 'Lit king 180', 1.8, 2.0),
  cabinet('nightstand', 'Table de chevet', 'Chambre', 0.45, 0.5, 0.4, '#8a6a4a', 1),
  cabinet('wardrobe_2', 'Armoire 2 portes', 'Rangement', 1.2, 2.2, 0.6, '#a9855e', 2),
  cabinet('wardrobe_3', 'Armoire 3 portes', 'Rangement', 1.8, 2.2, 0.6, '#d8d3c8', 3),
  cabinet('dresser', 'Commode', 'Chambre', 1.0, 0.85, 0.5, '#8a6a4a', 3),
  // Salon
  sofa('sofa_2', 'Canapé 2 places', 1.6, 2),
  sofa('sofa_3', 'Canapé 3 places', 2.2, 3),
  sofa('armchair', 'Fauteuil', 0.9, 1),
  table('coffee_table', 'Table basse', 'Salon', 1.0, 0.55, 0.42, '#6b4a2e'),
  table('side_table', 'Bout de canapé', 'Salon', 0.45, 0.45, 0.55, '#6b4a2e', true),
  {
    id: 'tv_unit', name: 'Meuble TV + écran 55"', category: 'Salon', size: [1.6, 1.2, 0.45], color: '#2b2b2b',
    parts: [box([0, 0.25, 0], [1.6, 0.5, 0.45], { tint: true, mat: 'gloss' }), box([0, 0.9, -0.15], [1.22, 0.7, 0.03], { color: '#111111', mat: 'matte' }), box([0, 0.9, -0.17], [1.16, 0.64, 0.005], { color: '#2f4f6f', mat: 'screen' })],
  },
  {
    id: 'bookshelf', name: 'Bibliothèque', category: 'Rangement', size: [0.8, 2.0, 0.3], color: '#c8b48e',
    parts: [box([0, 1, 0], [0.8, 2.0, 0.3], { tint: true }), ...[0.4, 0.8, 1.2, 1.6].map((y) => box([0, y, 0.05], [0.72, 0.02, 0.26], { color: '#3a2a1a' })),
      ...[0.2, 0.6, 1.0, 1.4, 1.8].map((y, i) => box([0, y, 0.02], [0.7, 0.3, 0.2], { color: ['#8b3a3a', '#3a5f8b', '#5f8b3a', '#8b6f3a', '#5a3a8b'][i] }))],
  },
  { id: 'rug', name: 'Tapis 2×3', category: 'Déco', size: [2.0, 0.02, 3.0], color: '#9c6b5a', parts: [box([0, 0.01, 0], [2, 0.02, 3], { tint: true, rough: 1, mat: 'fabric' })] },
  { id: 'rug_round', name: 'Tapis rond', category: 'Déco', size: [1.6, 0.02, 1.6], color: '#b8a48c', parts: [cyl([0, 0.01, 0], [0.8, 0.02, 0.8], { tint: true, rough: 1 })] },
  // a potted plant: a tapered terracotta pot with soil, a stem, and leaves spiralling up it by the
  // golden angle, each a thin oval on its own stalk, so light and shadow pass between them
  { id: 'plant', name: 'Plante verte', category: 'Déco', size: [0.5, 1.4, 0.5], color: '#3f8a3f', parts: [
    cyl([0, 0.08, 0], [0.12, 0.16, 0.12], { color: '#a8552f', mat: 'ceramic', rough: 0.8 }),
    cyl([0, 0.24, 0], [0.145, 0.16, 0.145], { color: '#b5623a', mat: 'ceramic', rough: 0.8 }),
    cyl([0, 0.335, 0], [0.165, 0.03, 0.165], { color: '#bd6a40', mat: 'ceramic', rough: 0.8 }),
    cyl([0, 0.345, 0], [0.14, 0.012, 0.14], { color: '#3b2a1c', rough: 1 }),
    cyl([0, 0.8, 0], [0.014, 0.92, 0.014], { color: '#5a4a2c', mat: 'wood' }),
    ...Array.from({ length: 26 }, (_, i): Part[] => {
      const a = i * 2.39996, y = 0.46 + i * 0.034, reach = 0.13 - i * 0.003, r = 0.13 - i * 0.003
      const along = Math.abs(Math.cos(a)) > Math.abs(Math.sin(a)) // the oval's long side points away from the stem
      const [x, z] = [Math.cos(a) * reach, Math.sin(a) * reach]
      return [
        box([x / 2, y - 0.012, z / 2], along ? [reach, 0.008, 0.008] : [0.008, 0.008, reach], { color: '#4f6b2f', mat: 'plant' }),
        cyl([x, y, z], along ? [r, 0.012, r * 0.62] : [r * 0.62, 0.012, r], i % 3 ? { tint: true, mat: 'plant', rough: 1 } : { color: '#2f6f37', mat: 'plant', rough: 1 }),
      ]
    }).flat(),
    cyl([0, 1.33, 0], [0.05, 0.012, 0.035], { tint: true, mat: 'plant', rough: 1 }),
  ] },
  { id: 'mirror', name: 'Miroir sur pied', category: 'Déco', size: [0.5, 1.6, 0.05], color: '#c9d9e6', parts: [box([0, 0.8, 0], [0.5, 1.6, 0.03], { color: '#3a2a1a' }), box([0, 0.8, 0.017], [0.44, 1.5, 0.005], { tint: true, mat: 'metal', rough: 0.05 })] },
  // Luminaires: `light.glow` is the part that shines; everything else is the fitting
  { id: 'floor_lamp', name: 'Lampadaire', category: 'Luminaires', size: [0.4, 1.7, 0.4], color: '#2a2a2a', parts: [cyl([0, 0.015, 0], [0.15, 0.03, 0.15], { tint: true, mat: 'metal' }), cyl([0, 0.72, 0], [0.015, 1.38, 0.015], { tint: true, mat: 'metal' })],
    light: { glow: cyl([0, 1.55, 0], [0.2, 0.3, 0.2]), power: 1 } },
  { id: 'arc_lamp', name: 'Lampadaire arc', category: 'Luminaires', size: [0.4, 1.9, 1.3], color: '#b9b9b9', parts: [
    cyl([0, 0.03, -0.45], [0.18, 0.06, 0.18], { color: '#2a2a2a', mat: 'gloss' }), cyl([0, 0.95, -0.45], [0.015, 1.8, 0.015], { tint: true, mat: 'metal' }),
    box([0, 1.86, 0], [0.03, 0.03, 0.93], { tint: true, mat: 'metal' }), cyl([0, 1.76, 0.45], [0.008, 0.18, 0.008], { tint: true, mat: 'metal' })],
    light: { glow: cyl([0, 1.58, 0.45], [0.19, 0.2, 0.19]), power: 1.2 } },
  { id: 'table_lamp', name: 'Lampe à poser', category: 'Luminaires', size: [0.28, 0.48, 0.28], color: '#c9b79a', parts: [cyl([0, 0.11, 0], [0.07, 0.22, 0.07], { tint: true, mat: 'ceramic' }), cyl([0, 0.26, 0], [0.01, 0.08, 0.01], { color: '#888', mat: 'metal' })],
    light: { glow: cyl([0, 0.38, 0], [0.14, 0.2, 0.14]), power: 0.6 } },
  { id: 'desk_lamp', name: 'Lampe de bureau', category: 'Luminaires', size: [0.18, 0.45, 0.4], color: '#2a2a2a', parts: [
    cyl([0, 0.01, -0.12], [0.08, 0.02, 0.08], { tint: true, mat: 'metal' }), cyl([0, 0.21, -0.12], [0.01, 0.4, 0.01], { tint: true, mat: 'metal' }),
    box([0, 0.42, 0.02], [0.02, 0.02, 0.3], { tint: true, mat: 'metal' }), box([0, 0.415, 0.12], [0.07, 0.03, 0.14], { tint: true, mat: 'metal' })],
    light: { glow: box([0, 0.395, 0.12], [0.05, 0.012, 0.12]), power: 0.45 } },
  { id: 'lantern', name: 'Lanterne en papier', category: 'Luminaires', size: [0.4, 0.6, 0.4], color: '#2a2a2a', parts: [cyl([0, 0.02, 0], [0.12, 0.04, 0.12], { tint: true, mat: 'wood' })],
    light: { glow: cyl([0, 0.32, 0], [0.2, 0.56, 0.2]), power: 0.7 } },
  { id: 'light_bar', name: 'Barre lumineuse d’angle', category: 'Luminaires', size: [0.14, 1.5, 0.14], color: '#2a2a2a', parts: [cyl([0, 0.01, 0], [0.07, 0.02, 0.07], { tint: true, mat: 'metal' }), box([0, 0.76, -0.012], [0.03, 1.48, 0.012], { tint: true, mat: 'metal' })],
    light: { glow: box([0, 0.76, 0.004], [0.022, 1.46, 0.02]), power: 0.8 } },
  { id: 'led_strip', name: 'Ruban LED 1 m', category: 'Luminaires', size: [1.0, 0.015, 0.02], color: '#dddddd', parts: [box([0, 0.003, 0], [1.0, 0.006, 0.02], { tint: true })],
    light: { glow: box([0, 0.01, 0], [1.0, 0.009, 0.014]), power: 0.5 } },
  { id: 'wall_sconce', name: 'Applique murale', category: 'Luminaires', size: [0.16, 1.85, 0.14], color: '#b08d57', parts: [box([0, 1.7, -0.06], [0.1, 0.16, 0.02], { tint: true, mat: 'metal' }), box([0, 1.7, -0.02], [0.02, 0.02, 0.07], { tint: true, mat: 'metal' })],
    light: { glow: cyl([0, 1.72, 0.03], [0.07, 0.2, 0.04]), power: 0.6 } },
  { id: 'neon_sign', name: 'Néon mural', category: 'Luminaires', size: [0.8, 1.75, 0.05], color: '#1a1a1a', parts: [box([0, 1.5, -0.015], [0.8, 0.4, 0.01], { tint: true })],
    light: { glow: box([0, 1.5, 0.005], [0.66, 0.05, 0.03]), power: 0.5 } },
  { id: 'pendant', name: 'Suspension', category: 'Luminaires', size: [0.4, 2.5, 0.4], color: '#2a2a2a', hang: true, parts: [cyl([0, 2.49, 0], [0.05, 0.02, 0.05], { tint: true, mat: 'metal' }), cyl([0, 2.27, 0], [0.004, 0.44, 0.004], { tint: true })],
    light: { glow: cyl([0, 1.95, 0], [0.2, 0.22, 0.2]), power: 1.1 } },
  { id: 'chandelier', name: 'Lustre', category: 'Luminaires', size: [0.8, 2.5, 0.8], color: '#b08d57', hang: true, parts: [
    cyl([0, 2.49, 0], [0.06, 0.02, 0.06], { tint: true, mat: 'metal' }), cyl([0, 2.2, 0], [0.008, 0.58, 0.008], { tint: true, mat: 'metal' }),
    box([0, 1.9, 0], [0.7, 0.02, 0.02], { tint: true, mat: 'metal' }), box([0, 1.9, 0], [0.02, 0.02, 0.7], { tint: true, mat: 'metal' }),
    ...[[-0.34, 0], [0.34, 0], [0, -0.34], [0, 0.34]].map(([x, z]) => cyl([x, 1.94, z], [0.035, 0.08, 0.035], { color: '#f3efe6', mat: 'ceramic' }))],
    light: { glow: cyl([0, 1.82, 0], [0.09, 0.14, 0.09]), power: 1.8 } },
  { id: 'ceiling_spot', name: 'Spot de plafond', category: 'Luminaires', size: [0.12, 2.5, 0.12], color: '#f2f2f2', hang: true, parts: [cyl([0, 2.47, 0], [0.06, 0.06, 0.06], { tint: true, mat: 'metal' })],
    light: { glow: cyl([0, 2.435, 0], [0.045, 0.012, 0.045]), power: 0.7 } },
  { id: 'track_spots', name: 'Rail de spots', category: 'Luminaires', size: [1.2, 2.5, 0.1], color: '#1f1f1f', hang: true, parts: [
    box([0, 2.48, 0], [1.2, 0.03, 0.04], { tint: true, mat: 'metal' }), ...[-0.42, 0, 0.42].map((x) => cyl([x, 2.41, 0], [0.04, 0.1, 0.04], { tint: true, mat: 'metal' }))],
    light: { glow: box([0, 2.355, 0], [0.92, 0.012, 0.06]), power: 1.4 } },
  // built-in and wall-mounted pieces
  // a floor-to-ceiling fitted closet: five equal leaves, hung as two pairs and a single (left to right, facing it)
  { id: 'closet_fitted', name: 'Placard intégré 5 portes', category: 'Rangement', size: [3.0, 2.5, 0.6], color: '#ddd6cb', parts: [
    box([0, 1.25, -0.01], [3.0, 2.5, 0.58], { tint: true, mat: 'wood' }),
    ...Array.from({ length: 5 }, (_, i) => box([-1.2 + i * 0.6, 1.26, 0.287], [0.588, 2.42, 0.018], { tint: true, mat: 'wood' })),
    // handles where the leaves meet: pair, pair, and the single one hinged on the right
    ...[-0.94, -0.86, 0.26, 0.34, 0.96].map((x) => box([x, 1.1, 0.305], [0.014, 0.32, 0.02], { color: '#8d8f94', mat: 'metal' })),
  ] },
  // shoe cabinets with tilt-out compartments: each front tips forward on its lower edge
  ...([['shoe_tilt_3', 'Meuble à chaussures 3 abattants', 1.6, 3, 1], ['shoe_tilt_4', 'Meuble à chaussures 4 abattants', 1.4, 2, 2]] as const).map(([id, name, h, rows, cols]): CatalogEntry => ({
    id, name, category: 'Rangement', size: [1.0, h, 0.4], color: '#ddd6cb', parts: [
      box([0, h / 2, -0.01], [1.0, h, 0.38], { tint: true, mat: 'wood' }),
      ...Array.from({ length: rows * cols }, (_, n) => {
        const r = Math.floor(n / cols), c = n % cols, fw = 1.0 / cols, fh = (h - 0.06) / rows
        const x = -0.5 + fw * (c + 0.5), y = 0.04 + fh * (r + 0.5)
        return [box([x, y, 0.187], [fw - 0.016, fh - 0.016, 0.018], { tint: true, mat: 'wood' }), box([x, y + fh / 2 - 0.07, 0.202], [Math.min(0.3, fw - 0.2), 0.018, 0.016], { color: '#8d8f94', mat: 'metal' })]
      }).flat(),
    ],
  })),
  { id: 'tv_wall', name: 'TV murale 55"', category: 'Salon', size: [1.23, 1.55, 0.06], color: '#111214', parts: [box([0, 1.19, 0], [1.23, 0.7, 0.04], { tint: true, mat: 'metal' }), box([0, 1.19, 0.021], [1.21, 0.68, 0.004], { mat: 'screen' })] },
  { id: 'tv_bench', name: 'Banc TV', category: 'Salon', size: [1.5, 0.54, 0.36], color: '#1c1d20', parts: [
    box([0, 0.33, 0], [1.5, 0.42, 0.36], { tint: true, mat: 'metal' }), ...legs(1.5, 0.36, 0.12, 0.012, '#111', 'metal'),
    ...[-0.5, 0, 0.5].map((x) => box([x, 0.33, 0.181], [0.48, 0.38, 0.004], { color: 'rgba(0,0,0,0.15)' }))] },
  { id: 'game_console', name: 'Console de jeux', category: 'Salon', size: [0.26, 0.4, 0.12], color: '#f1f1f1', parts: [
    box([-0.05, 0.2, 0], [0.1, 0.4, 0.26 * 0.42], { tint: true, mat: 'gloss' }), box([-0.05, 0.2, 0], [0.04, 0.36, 0.115], { color: '#15161a', mat: 'gloss' }),
    box([0.08, 0.025, 0.01], [0.1, 0.05, 0.07], { color: '#15161a' }), cyl([0.045, 0.03, 0.04], [0.02, 0.06, 0.03], { color: '#15161a' }), cyl([0.115, 0.03, 0.04], [0.02, 0.06, 0.03], { color: '#15161a' })] },
  { id: 'figurine', name: 'Figurine', category: 'Déco', size: [0.1, 0.24, 0.1], color: '#c4513a', parts: [
    cyl([0, 0.01, 0], [0.05, 0.02, 0.05], { color: '#1a1a1a' }), cyl([-0.018, 0.07, 0], [0.014, 0.1, 0.014], { color: '#2b2f3a' }), cyl([0.018, 0.07, 0], [0.014, 0.1, 0.014], { color: '#2b2f3a' }),
    box([0, 0.155, 0], [0.07, 0.08, 0.04], { tint: true }), cyl([0, 0.215, 0], [0.024, 0.045, 0.024], { color: '#e3b79a' })] },
  // a wall hook with a headset on it
  { id: 'headset_hook', name: 'Casque sur support mural', category: 'Bureau', size: [0.22, 1.65, 0.12], color: '#1b1c20', parts: [
    box([0, 1.56, -0.052], [0.06, 0.1, 0.012], { color: '#8d8f94', mat: 'metal' }), box([0, 1.585, 0], [0.03, 0.02, 0.1], { color: '#8d8f94', mat: 'metal' }),
    box([0, 1.6, 0.01], [0.2, 0.022, 0.04], { tint: true }), box([-0.095, 1.53, 0.01], [0.014, 0.14, 0.03], { tint: true }), box([0.095, 1.53, 0.01], [0.014, 0.14, 0.03], { tint: true }),
    box([-0.1, 1.44, 0.01], [0.04, 0.1, 0.085], { tint: true, mat: 'gloss' }), box([0.1, 1.44, 0.01], [0.04, 0.1, 0.085], { tint: true, mat: 'gloss' })] },
  { id: 'keyboard_set', name: 'Clavier et souris', category: 'Bureau', size: [0.7, 0.03, 0.3], color: '#1b1c20', parts: [
    box([0, 0.002, 0], [0.7, 0.004, 0.3], { color: '#26282d', mat: 'fabric' }), box([-0.08, 0.016, 0], [0.44, 0.024, 0.14], { tint: true }), cyl([0.26, 0.016, 0.01], [0.03, 0.024, 0.05], { tint: true })] },
  { id: 'tv_wall_75', name: 'TV murale 75"', category: 'Salon', size: [1.68, 1.8, 0.06], color: '#111214', parts: [box([0, 1.3, 0], [1.68, 0.96, 0.04], { tint: true, mat: 'metal' }), box([0, 1.3, 0.021], [1.66, 0.94, 0.004], { mat: 'screen' })] },
  // hung on the wall, nothing touching the floor
  { id: 'tv_floating', name: 'Meuble TV suspendu', category: 'Salon', size: [1.8, 0.62, 0.38], color: '#b08a5e', parts: [
    box([0, 0.46, 0], [1.8, 0.32, 0.38], { tint: true, mat: 'wood' }), ...[-0.6, 0, 0.6].map((x) => box([x, 0.46, 0.191], [0.585, 0.29, 0.004], { color: 'rgba(0,0,0,0.15)' }))] },
  // a handheld console in its dock: screen in the middle, a coloured controller each side
  { id: 'console_dock', name: 'Console portable sur dock', category: 'Salon', size: [0.3, 0.14, 0.06], color: '#15161a', parts: [
    box([0, 0.055, -0.012], [0.19, 0.11, 0.03], { tint: true }), box([0, 0.075, 0.012], [0.2, 0.12, 0.012], { mat: 'screen' }),
    box([-0.122, 0.075, 0.012], [0.04, 0.12, 0.016], { color: '#3d8fd9' }), box([0.122, 0.075, 0.012], [0.04, 0.12, 0.016], { color: '#e0503c' })] },
  // games on edge in a rack, and two controllers on their charging stand
  { id: 'game_organizer', name: 'Range-jeux et manettes', category: 'Salon', size: [0.42, 0.2, 0.16], color: '#15161a', parts: [
    box([-0.08, 0.01, 0], [0.26, 0.02, 0.15], { tint: true }), box([-0.205, 0.07, 0], [0.01, 0.14, 0.15], { tint: true }), box([0.045, 0.07, 0], [0.01, 0.14, 0.15], { tint: true }),
    ...Array.from({ length: 12 }, (_, i) => box([-0.19 + i * 0.02, 0.105, 0], [0.015, 0.17, 0.135], { color: i < 7 ? '#2a5bb0' : '#d23b33' })),
    box([0.14, 0.015, 0], [0.13, 0.03, 0.1], { tint: true }),
    ...[0.11, 0.17].flatMap((x, i) => [box([x, 0.09, 0], [0.04, 0.12, 0.1], { color: i ? '#15161a' : '#f1f1f1' }), box([x, 0.16, -0.035], [0.04, 0.05, 0.03], { color: i ? '#15161a' : '#f1f1f1' }), box([x, 0.16, 0.035], [0.04, 0.05, 0.03], { color: i ? '#15161a' : '#f1f1f1' })])] },
  lsofa('right', false), lsofa('left', false), lsofa('right', true), lsofa('left', true),
  // built round a wall-mounted TV: a column of shelves each side, cupboards across the top, a dark panel behind the screen and a light under the bridge
  { id: 'media_wall', name: 'Meuble mural autour de la TV', category: 'Salon', size: [2.8, 2.4, 0.35], color: '#b08a5e', parts: [
    box([0, 2.15, 0], [2.8, 0.5, 0.35], { tint: true, mat: 'wood' }), ...[-1.05, -0.35, 0.35, 1.05].map((x) => box([x, 2.15, 0.176], [0.68, 0.46, 0.004], { color: 'rgba(0,0,0,0.15)' })),
    box([0, 1.27, -0.165], [1.9, 1.26, 0.02], { color: '#23262b', mat: 'matte' }),
    ...[-1, 1].flatMap((sx) => [
      box([sx * 1.39, 0.95, 0], [0.02, 1.9, 0.35], { tint: true, mat: 'wood' }), box([sx * 0.96, 0.95, 0], [0.02, 1.9, 0.35], { tint: true, mat: 'wood' }),
      box([sx * 1.175, 0.95, -0.165], [0.41, 1.9, 0.02], { tint: true, mat: 'wood' }),
      box([sx * 1.175, 0.31, 0], [0.41, 0.62, 0.35], { tint: true, mat: 'wood' }), box([sx * 1.175, 0.31, 0.176], [0.38, 0.58, 0.004], { color: 'rgba(0,0,0,0.15)' }),
      ...[1.05, 1.48].map((y) => box([sx * 1.175, y, 0], [0.41, 0.02, 0.33], { tint: true, mat: 'wood' }))]),
  ], light: { glow: box([0, 1.893, 0.1], [1.86, 0.012, 0.02]), power: 0.9 } },
  // a desk set-up: screens on arms, a tower hung under the top, and a rack for small computers
  { id: 'monitor_ultrawide', name: 'Écran ultralarge 34" incurvé', category: 'Bureau', size: [0.82, 0.72, 0.2], color: '#15161a', parts: [
    box([0, 0.01, -0.07], [0.12, 0.02, 0.1], { tint: true, mat: 'metal' }), cyl([0, 0.25, -0.07], [0.016, 0.46, 0.016], { tint: true, mat: 'metal' }), box([0, 0.47, -0.045], [0.06, 0.06, 0.05], { tint: true, mat: 'metal' }),
    // the curve, in three facets: the ends come forward
    box([0, 0.485, -0.01], [0.3, 0.37, 0.022], { mat: 'screen' }), box([-0.275, 0.485, 0.004], [0.26, 0.37, 0.022], { mat: 'screen' }), box([0.275, 0.485, 0.004], [0.26, 0.37, 0.022], { mat: 'screen' }),
    box([0, 0.69, 0.0], [0.45, 0.022, 0.03], { tint: true, mat: 'metal' })] }, // light bar
  { id: 'monitor_portrait', name: 'Écran vertical 27"', category: 'Bureau', size: [0.36, 0.83, 0.2], color: '#15161a', parts: [
    box([0, 0.01, -0.07], [0.12, 0.02, 0.1], { tint: true, mat: 'metal' }), cyl([0, 0.25, -0.07], [0.016, 0.46, 0.016], { tint: true, mat: 'metal' }), box([0, 0.5, -0.045], [0.06, 0.06, 0.05], { tint: true, mat: 'metal' }),
    box([0, 0.5, -0.01], [0.35, 0.62, 0.022], { mat: 'screen' })] },
  { id: 'pc_hung', name: 'Tour PC suspendue sous le bureau', category: 'Bureau', size: [0.24, 0.74, 0.48], color: '#17181c', parts: [
    box([0, 0.44, 0], [0.21, 0.46, 0.45], { tint: true, mat: 'metal' }), box([-0.106, 0.44, 0], [0.004, 0.4, 0.39], { color: '#9fb4c8', mat: 'glass' }),
    // the cradle: a plate screwed or clamped under the top, two straps round the case
    box([0, 0.735, 0], [0.24, 0.01, 0.3], { color: '#8d8f94', mat: 'metal' }), ...[-0.14, 0.14].flatMap((z) => [
      box([-0.115, 0.47, z], [0.006, 0.53, 0.03], { color: '#8d8f94', mat: 'metal' }), box([0.115, 0.47, z], [0.006, 0.53, 0.03], { color: '#8d8f94', mat: 'metal' }), box([0, 0.205, z], [0.236, 0.006, 0.03], { color: '#8d8f94', mat: 'metal' })])] },
  // an open-frame rack: a switch and power at the bottom, two small supercomputers, three dev kits, ten boards on edge, and a screen with its switch on top
  { id: 'ai_rig', name: 'Rig IA (2 DGX, 3 AGX, 10 Jetson)', category: 'Bureau', size: [0.5, 0.86, 0.32], color: '#b9bcc2', parts: [
    ...[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([sx, sz]) => box([sx * 0.24, 0.31, sz * 0.15], [0.02, 0.62, 0.02], { tint: true, mat: 'metal' })),
    ...[0.61, 0.005].flatMap((y) => [box([0, y, -0.15], [0.5, 0.02, 0.02], { tint: true, mat: 'metal' }), box([0, y, 0.15], [0.5, 0.02, 0.02], { tint: true, mat: 'metal' }), box([-0.24, y, 0], [0.02, 0.02, 0.28], { tint: true, mat: 'metal' }), box([0.24, y, 0], [0.02, 0.02, 0.28], { tint: true, mat: 'metal' })]),
    ...[0.012, 0.15, 0.3, 0.45].map((y) => box([0, y, 0], [0.46, 0.006, 0.28], { color: '#1c1d21', mat: 'metal' })),
    box([-0.08, 0.04, 0.02], [0.28, 0.044, 0.18], { color: '#22364f', mat: 'metal' }), ...Array.from({ length: 8 }, (_, i) => box([-0.185 + i * 0.03, 0.04, 0.111], [0.018, 0.014, 0.004], { color: '#d9a441' })),
    box([0.17, 0.045, 0], [0.09, 0.05, 0.26], { color: '#111', mat: 'matte' }),
    ...[-0.1, 0.1].flatMap((x) => [box([x, 0.18, 0.01], [0.15, 0.051, 0.15], { color: '#c9b27a', mat: 'gloss' }), box([x, 0.18, 0.087], [0.13, 0.035, 0.004], { color: '#3a3324' })]),
    ...[-0.15, 0, 0.15].flatMap((x) => [box([x, 0.34, 0.01], [0.11, 0.072, 0.11], { color: '#2a2c31', mat: 'metal' }), box([x, 0.375, 0.01], [0.09, 0.004, 0.09], { color: '#76b900' })]),
    ...Array.from({ length: 10 }, (_, i) => [box([-0.171 + i * 0.038, 0.495, 0.01], [0.004, 0.08, 0.1], { color: '#1f6b3a' }), box([-0.162 + i * 0.038, 0.5, 0.01], [0.014, 0.05, 0.06], { color: '#101113', mat: 'metal' })]).flat(),
    box([0, 0.38, -0.142], [0.36, 0.3, 0.012], { color: '#101113' }), // fan wall at the back
    // on top: the switch that picks a machine, and the small screen it feeds
    box([-0.11, 0.642, 0.06], [0.22, 0.04, 0.12], { color: '#15161a', mat: 'metal' }), ...Array.from({ length: 6 }, (_, i) => box([-0.19 + i * 0.032, 0.642, 0.121], [0.014, 0.012, 0.004], { color: i === 2 ? '#76b900' : '#3a3d44' })),
    cyl([0.14, 0.68, -0.08], [0.008, 0.12, 0.008], { tint: true, mat: 'metal' }), box([0.12, 0.77, -0.06], [0.25, 0.16, 0.014], { color: '#15161a', mat: 'metal' }), box([0.12, 0.77, -0.052], [0.235, 0.145, 0.004], { mat: 'screen' })] },
  { id: 'keyboard_wall', name: 'Clavier exposé au mur', category: 'Bureau', size: [0.36, 1.58, 0.04], color: '#2b5fa8', parts: [box([0, 1.5, -0.005], [0.36, 0.13, 0.02], { color: '#1b1c20' }), box([0, 1.505, 0.01], [0.33, 0.1, 0.012], { tint: true })] },
  { id: 'controller_wall', name: 'Manette sur crochet', category: 'Bureau', size: [0.16, 1.56, 0.07], color: '#e8e8ea', parts: [
    box([0, 1.5, -0.02], [0.03, 0.03, 0.03], { color: '#8d8f94', mat: 'metal' }), box([0, 1.5, 0.01], [0.15, 0.05, 0.035], { tint: true }), box([-0.06, 1.465, 0.01], [0.035, 0.07, 0.035], { tint: true }), box([0.06, 1.465, 0.01], [0.035, 0.07, 0.035], { tint: true })] },
  { id: 'retro_console', name: 'Console rétro', category: 'Salon', size: [0.26, 0.09, 0.2], color: '#c9c7c0', parts: [
    box([0, 0.03, 0], [0.26, 0.06, 0.2], { tint: true }), box([0, 0.075, -0.02], [0.12, 0.03, 0.02], { color: '#6b6f78' }), box([-0.08, 0.063, 0.07], [0.03, 0.006, 0.02], { color: '#c4513a' }), box([-0.03, 0.063, 0.07], [0.03, 0.006, 0.02], { color: '#7a5cff' })] },
  { id: 'game_cartridges', name: 'Cartouches de jeux', category: 'Déco', size: [0.24, 0.11, 0.08], color: '#6b6f78', parts: ['#c4513a', '#d9a441', '#3d6fb0', '#3d8a5f', '#7a5cff', '#c9c7c0'].map((c, i) => box([-0.1 + i * 0.04, 0.055, 0], [0.034, 0.11, 0.08], { color: c })) },
  { id: 'soundbar', name: 'Barre de son', category: 'Salon', size: [0.55, 0.07, 0.07], color: '#17181c', parts: [box([0, 0.035, 0], [0.55, 0.07, 0.07], { tint: true, mat: 'fabric' })] },
  { id: 'mic_arm', name: 'Micro sur bras', category: 'Bureau', size: [0.1, 0.55, 0.5], color: '#17181c', parts: [
    box([0, 0.02, -0.2], [0.06, 0.04, 0.06], { tint: true, mat: 'metal' }), cyl([0, 0.26, -0.2], [0.01, 0.44, 0.01], { tint: true, mat: 'metal' }), box([0, 0.48, -0.02], [0.02, 0.02, 0.38], { tint: true, mat: 'metal' }), cyl([0, 0.41, 0.16], [0.028, 0.13, 0.028], { color: '#2a2c31', mat: 'metal' })] },
  { id: 'stream_deck', name: 'Pupitre de raccourcis', category: 'Bureau', size: [0.12, 0.06, 0.09], color: '#17181c', parts: [box([0, 0.025, 0], [0.12, 0.05, 0.09], { tint: true }), ...Array.from({ length: 6 }, (_, i) => box([-0.036 + (i % 3) * 0.036, 0.052, -0.016 + Math.floor(i / 3) * 0.034], [0.028, 0.004, 0.026], { color: ['#c4513a', '#d9a441', '#3d6fb0', '#3d8a5f', '#7a5cff', '#e8e8ea'][i] }))] },
  { id: 'footrest', name: 'Repose-pieds', category: 'Bureau', size: [0.45, 0.12, 0.33], color: '#22242a', parts: [box([0, 0.06, 0], [0.45, 0.12, 0.33], { tint: true, mat: 'fabric' })] },
  // things that make a room lived in
  { id: 'monitor', name: 'Écran 27"', category: 'Bureau', size: [0.62, 0.46, 0.2], color: '#1c1c1c', parts: [box([0, 0.01, 0], [0.24, 0.02, 0.18], { tint: true, mat: 'metal' }), box([0, 0.08, -0.03], [0.04, 0.14, 0.03], { tint: true, mat: 'metal' }), box([0, 0.28, 0], [0.62, 0.36, 0.025], { mat: 'screen' })] },
  { id: 'laptop', name: 'Ordinateur portable', category: 'Bureau', size: [0.33, 0.22, 0.23], color: '#b9bcc2', parts: [box([0, 0.008, 0], [0.33, 0.016, 0.23], { tint: true, mat: 'metal' }), box([0, 0.12, -0.11], [0.33, 0.21, 0.008], { mat: 'screen' })] },
  { id: 'pc_tower', name: 'Tour PC', category: 'Bureau', size: [0.22, 0.46, 0.45], color: '#17181c', parts: [box([0, 0.23, 0], [0.22, 0.46, 0.45], { tint: true, mat: 'metal' }), box([0.111, 0.23, 0], [0.004, 0.4, 0.39], { color: '#9fb4c8', mat: 'glass' })] },
  { id: 'printer', name: 'Imprimante', category: 'Bureau', size: [0.42, 0.2, 0.36], color: '#e7e7e7', parts: [box([0, 0.1, 0], [0.42, 0.2, 0.36], { tint: true }), box([0, 0.06, 0.185], [0.3, 0.02, 0.02], { color: '#222' })] },
  { id: 'pegboard', name: 'Panneau perforé', category: 'Bureau', size: [0.76, 1.75, 0.04], color: '#f0ece2', parts: [box([0, 1.45, -0.01], [0.76, 0.56, 0.012], { tint: true, mat: 'wood' }), box([-0.2, 1.36, 0.008], [0.25, 0.015, 0.1], { tint: true, mat: 'wood' }), box([0.2, 1.56, 0.008], [0.2, 0.015, 0.1], { tint: true, mat: 'wood' })] },
  { id: 'server_rack', name: 'Baie informatique', category: 'Bureau', size: [0.6, 1.2, 0.8], color: '#1b1d22', parts: [box([0, 0.6, 0], [0.6, 1.2, 0.8], { tint: true, mat: 'metal' }),
    ...Array.from({ length: 6 }, (_, i) => box([0, 0.2 + i * 0.16, 0.403], [0.5, 0.1, 0.006], { color: '#2e3138', mat: 'metal' }))] },
  { id: 'speaker', name: 'Enceinte', category: 'Salon', size: [0.24, 0.95, 0.3], color: '#22201e', parts: [box([0, 0.475, 0], [0.24, 0.95, 0.3], { tint: true, mat: 'wood' }), cyl([0, 0.72, 0.151], [0.07, 0.004, 0.07], { color: '#0c0c0c' }), cyl([0, 0.4, 0.151], [0.09, 0.004, 0.09], { color: '#0c0c0c' })] },
  { id: 'bean_bag', name: 'Pouf poire', category: 'Salon', size: [0.9, 0.7, 0.9], color: '#8a5a44', parts: [cyl([0, 0.2, 0], [0.45, 0.4, 0.45], { tint: true, mat: 'fabric' }), cyl([0, 0.5, -0.1], [0.32, 0.3, 0.3], { tint: true, mat: 'fabric' })] },
  { id: 'fireplace', name: 'Cheminée', category: 'Salon', size: [1.3, 1.15, 0.4], color: '#e9e4da', parts: [
    box([-0.52, 0.5, 0], [0.26, 1.0, 0.4], { tint: true }), box([0.52, 0.5, 0], [0.26, 1.0, 0.4], { tint: true }), box([0, 0.85, 0], [0.78, 0.3, 0.4], { tint: true }),
    box([0, 1.075, 0.02], [1.3, 0.15, 0.44], { tint: true }), box([0, 0.35, -0.15], [0.78, 0.7, 0.1], { color: '#1a1a1a' }), box([0, 0.06, 0.02], [0.6, 0.12, 0.2], { color: '#3a2a1a', mat: 'wood' })] },
  { id: 'piano', name: 'Piano droit', category: 'Salon', size: [1.5, 1.2, 0.6], color: '#141414', parts: [box([0, 0.6, -0.1], [1.5, 1.2, 0.4], { tint: true, mat: 'gloss' }), box([0, 0.68, 0.19], [1.4, 0.06, 0.22], { tint: true, mat: 'gloss' }), box([0, 0.715, 0.2], [1.24, 0.012, 0.15], { color: '#f6f3ea', mat: 'gloss' })] },
  { id: 'guitar', name: 'Guitare sur pied', category: 'Salon', size: [0.4, 1.05, 0.35], color: '#b9773f', parts: [
    box([0, 0.2, 0], [0.38, 0.3, 0.1], { tint: true, mat: 'gloss' }), box([0, 0.44, 0], [0.28, 0.2, 0.1], { tint: true, mat: 'gloss' }), box([0, 0.78, 0], [0.05, 0.5, 0.025], { color: '#3a2a1a', mat: 'wood' }), box([0, 0.03, -0.08], [0.36, 0.02, 0.3], { color: '#222', mat: 'metal' })] },
  { id: 'aquarium', name: 'Aquarium', category: 'Déco', size: [1.0, 1.25, 0.4], color: '#2b2b2b', parts: [box([0, 0.35, 0], [1.0, 0.7, 0.4], { tint: true, mat: 'wood' }), box([0, 0.95, 0], [1.0, 0.5, 0.4], { color: '#7fc4d8', mat: 'glass' }), box([0, 1.225, 0], [1.0, 0.05, 0.4], { tint: true })] },
  { id: 'wall_art', name: 'Tableau', category: 'Déco', size: [0.8, 1.9, 0.04], color: '#c98f6b', parts: [box([0, 1.55, -0.008], [0.8, 0.6, 0.02], { color: '#1e1e1e', mat: 'wood' }), box([0, 1.55, 0.004], [0.72, 0.52, 0.006], { tint: true })] },
  { id: 'wall_clock', name: 'Horloge murale', category: 'Déco', size: [0.35, 1.95, 0.05], color: '#f4f1ea', parts: [box([0, 1.75, 0], [0.35, 0.35, 0.03], { color: '#222' }), box([0, 1.75, 0.016], [0.31, 0.31, 0.004], { tint: true }), box([0, 1.8, 0.02], [0.012, 0.11, 0.004], { color: '#222' }), box([0.04, 1.75, 0.02], [0.09, 0.012, 0.004], { color: '#222' })] },
  { id: 'curtain', name: 'Rideau', category: 'Déco', size: [1.4, 2.4, 0.12], color: '#d8d2c4', parts: [cyl([0, 2.36, 0], [0.7, 0.03, 0.015], { color: '#333', mat: 'metal' }),
    ...Array.from({ length: 7 }, (_, i) => cyl([-0.6 + i * 0.2, 1.18, 0], [0.07, 2.34, 0.07], { tint: true, mat: 'fabric' }))] },
  { id: 'wall_shelf', name: 'Étagère murale', category: 'Rangement', size: [0.9, 1.55, 0.22], color: '#b98a5a', parts: [box([0, 1.5, 0], [0.9, 0.03, 0.22], { tint: true, mat: 'wood' })] },
  { id: 'vase', name: 'Vase', category: 'Déco', size: [0.18, 0.55, 0.18], color: '#d7c9b0', parts: [cyl([0, 0.15, 0], [0.09, 0.3, 0.09], { tint: true, mat: 'ceramic' }), cyl([0, 0.42, 0], [0.012, 0.26, 0.012], { color: '#4a6b3a', mat: 'plant' }), cyl([0, 0.52, 0], [0.07, 0.06, 0.07], { color: '#5d8748', mat: 'plant' })] },
  { id: 'books', name: 'Pile de livres', category: 'Déco', size: [0.24, 0.16, 0.18], color: '#7a4b3a', parts: [box([0, 0.02, 0], [0.24, 0.04, 0.17], { tint: true }), box([0.01, 0.06, 0], [0.22, 0.04, 0.16], { color: '#3d5a73' }), box([-0.01, 0.1, 0.005], [0.2, 0.04, 0.15], { color: '#d8cfbd' }), box([0, 0.14, 0], [0.19, 0.04, 0.14], { color: '#5b6b4a' })] },
  { id: 'cat_tree', name: 'Arbre à chat', category: 'Déco', size: [0.6, 1.4, 0.5], color: '#c8b79a', parts: [box([0, 0.02, 0], [0.6, 0.04, 0.5], { tint: true, mat: 'fabric' }), cyl([-0.15, 0.7, 0], [0.045, 1.32, 0.045], { color: '#b79c73', mat: 'fabric' }),
    box([-0.05, 0.75, 0], [0.4, 0.04, 0.4], { tint: true, mat: 'fabric' }), box([-0.15, 1.38, 0], [0.35, 0.04, 0.35], { tint: true, mat: 'fabric' }), box([0.15, 0.2, 0], [0.3, 0.3, 0.35], { tint: true, mat: 'fabric' })] },
  { id: 'treadmill', name: 'Tapis de course', category: 'Technique', size: [0.8, 1.35, 1.7], color: '#26282d', parts: [box([0, 0.1, 0.1], [0.8, 0.2, 1.5], { tint: true }), box([0, 0.205, 0.15], [0.55, 0.01, 1.3], { color: '#0e0e0e' }),
    cyl([-0.36, 0.7, -0.65], [0.025, 1.2, 0.025], { color: '#888', mat: 'metal' }), cyl([0.36, 0.7, -0.65], [0.025, 1.2, 0.025], { color: '#888', mat: 'metal' }), box([0, 1.28, -0.65], [0.78, 0.14, 0.1], { tint: true })] },
  { id: 'exercise_bike', name: 'Vélo d’appartement', category: 'Technique', size: [0.55, 1.3, 1.1], color: '#26282d', parts: [box([0, 0.03, 0], [0.5, 0.06, 1.1], { tint: true, mat: 'metal' }), box([0, 0.36, -0.3], [0.08, 0.56, 0.56], { tint: true }),
    box([0, 0.6, 0.1], [0.06, 0.9, 0.08], { tint: true, mat: 'metal' }), box([0, 1.02, 0.28], [0.22, 0.06, 0.28], { color: '#111', mat: 'fabric' }), box([0, 1.22, -0.35], [0.5, 0.04, 0.06], { color: '#111' }), box([0, 0.9, -0.35], [0.05, 0.7, 0.05], { tint: true, mat: 'metal' })] },
  { id: 'laundry_basket', name: 'Panier à linge', category: 'Salle de bain', size: [0.42, 0.6, 0.42], color: '#c9b48f', parts: [cyl([0, 0.3, 0], [0.21, 0.6, 0.21], { tint: true, mat: 'fabric' }), cyl([0, 0.6, 0], [0.19, 0.01, 0.19], { color: '#f1ede4', mat: 'fabric' })] },
  { id: 'trash_bin', name: 'Poubelle', category: 'Cuisine', size: [0.3, 0.65, 0.3], color: '#b9bcc2', parts: [cyl([0, 0.31, 0], [0.15, 0.62, 0.15], { tint: true, mat: 'metal' }), cyl([0, 0.635, 0], [0.155, 0.03, 0.155], { color: '#2a2a2a' })] },
  { id: 'microwave', name: 'Micro-ondes', category: 'Cuisine', size: [0.5, 0.3, 0.38], color: '#2a2a2a', parts: [box([0, 0.15, 0], [0.5, 0.3, 0.38], { tint: true, mat: 'metal' }), box([-0.06, 0.15, 0.191], [0.32, 0.22, 0.004], { mat: 'screen' })] },
  { id: 'coffee_machine', name: 'Machine à café', category: 'Cuisine', size: [0.22, 0.34, 0.36], color: '#8a1f1f', parts: [box([0, 0.17, -0.06], [0.22, 0.34, 0.24], { tint: true, mat: 'gloss' }), box([0, 0.02, 0.1], [0.2, 0.04, 0.14], { color: '#222', mat: 'metal' }), cyl([0, 0.27, 0.08], [0.03, 0.06, 0.03], { color: '#c0c0c0', mat: 'metal' })] },
  { id: 'high_chair', name: 'Chaise haute', category: 'Salle à manger', size: [0.55, 0.95, 0.6], color: '#e9e4d8', parts: [...legs(0.55, 0.6, 0.55, 0.018, '#c9b48f'), box([0, 0.57, 0], [0.38, 0.04, 0.36], { tint: true }), box([0, 0.78, -0.17], [0.38, 0.4, 0.03], { tint: true }), box([0, 0.72, 0.24], [0.46, 0.02, 0.24], { tint: true })] },
  // an open room divider: square wooden slats between a floor rail and a top rail
  { id: 'slat_partition', name: 'Claustra bois', category: 'Déco', size: [1.0, 2.4, 0.08], color: '#b98a5a', parts: [
    box([0, 0.03, 0], [1.0, 0.06, 0.08], { tint: true, mat: 'wood' }), box([0, 2.37, 0], [1.0, 0.06, 0.08], { tint: true, mat: 'wood' }),
    ...Array.from({ length: 8 }, (_, i) => box([-0.5 + 0.0625 + i * 0.125, 1.2, 0], [0.04, 2.28, 0.06], { tint: true, mat: 'wood' })),
  ] },
  // Salle à manger
  table('dining_table', 'Table 6 pers.', 'Salle à manger', 1.8, 0.9, 0.75, '#8a5a3a'),
  table('dining_table_round', 'Table ronde', 'Salle à manger', 1.2, 1.2, 0.75, '#8a5a3a', true),
  chair('dining_chair', 'Chaise', 'Salle à manger', '#5a3a2a'),
  cabinet('sideboard', 'Buffet', 'Salle à manger', 1.6, 0.85, 0.45, '#8a5a3a', 3),
  cabinet('vitrine', 'Vaisselier', 'Salle à manger', 1.2, 1.9, 0.45, '#a8785a', 2),
  // Cuisine
  cabinet('kitchen_base', 'Meuble bas 60', 'Cuisine', 0.6, 0.9, 0.6, '#e8e8e8', 1),
  cabinet('kitchen_base_120', 'Meuble bas 120', 'Cuisine', 1.2, 0.9, 0.6, '#e8e8e8', 2),
  { id: 'kitchen_wall', name: 'Meuble haut 60', category: 'Cuisine', size: [0.6, 0.7, 0.35], color: '#e8e8e8', parts: [box([0, 1.85, 0], [0.6, 0.7, 0.35], { tint: true })] },
  { id: 'kitchen_wall_120', name: 'Meuble haut 120', category: 'Cuisine', size: [1.2, 0.7, 0.35], color: '#e8e8e8', parts: [box([0, 1.85, 0], [1.2, 0.7, 0.35], { tint: true })] },
  { id: 'sink_unit', name: 'Évier', category: 'Cuisine', size: [0.8, 0.9, 0.6], color: '#e8e8e8', parts: [box([0, 0.45, 0], [0.8, 0.9, 0.6], { tint: true, mat: 'ceramic' }), box([0, 0.9, 0], [0.5, 0.02, 0.4], { color: '#9aa0a6' }), cyl([0, 1.05, -0.2], [0.015, 0.3, 0.015], { color: '#9aa0a6' })] },
  { id: 'stove', name: 'Cuisinière', category: 'Cuisine', size: [0.6, 0.9, 0.6], color: '#2b2b2b', parts: [box([0, 0.45, 0], [0.6, 0.9, 0.6], { tint: true, mat: 'metal' }), ...[[-0.15, -0.15], [0.15, -0.15], [-0.15, 0.15], [0.15, 0.15]].map(([x, z]) => cyl([x, 0.905, z], [0.09, 0.01, 0.09], { color: '#111' }))] },
  { id: 'fridge', name: 'Réfrigérateur', category: 'Cuisine', size: [0.6, 1.85, 0.65], color: '#f2f2f2', parts: [box([0, 0.925, 0], [0.6, 1.85, 0.65], { tint: true, mat: 'metal' }), box([0.25, 1.1, 0.33], [0.02, 0.5, 0.02], { color: '#999' })] },
  { id: 'island', name: 'Îlot central', category: 'Cuisine', size: [1.6, 0.9, 0.9], color: '#4a4a4a', parts: [box([0, 0.44, 0], [1.6, 0.88, 0.9], { tint: true }), box([0, 0.9, 0], [1.7, 0.04, 1.0], { color: '#d9d5cd' })] },
  { id: 'washer', name: 'Lave-linge', category: 'Technique', size: [0.6, 0.85, 0.6], color: '#f2f2f2', parts: [box([0, 0.425, 0], [0.6, 0.85, 0.6], { tint: true, mat: 'gloss' }), cyl([0, 0.45, 0.3], [0.2, 0.02, 0.2], { color: '#333' })] },
  // Salle de bain
  { id: 'bathtub', name: 'Baignoire', category: 'Salle de bain', size: [1.7, 0.6, 0.75], color: '#fafafa', parts: [box([0, 0.3, 0], [1.7, 0.6, 0.75], { tint: true, mat: 'ceramic' }), box([0, 0.5, 0], [1.5, 0.25, 0.55], { color: '#cfe0ea' })] },
  { id: 'shower', name: 'Douche 90', category: 'Salle de bain', size: [0.9, 2.1, 0.9], color: '#dfe9f0', parts: [box([0, 0.05, 0], [0.9, 0.1, 0.9], { color: '#fafafa' }), box([0, 1.1, -0.44], [0.9, 2.0, 0.02], { tint: true, mat: 'glass' }), box([-0.44, 1.1, 0], [0.02, 2.0, 0.9], { tint: true, mat: 'glass' }), cyl([-0.35, 1.9, -0.35], [0.01, 0.4, 0.01], { color: '#aaa' })] },
  { id: 'toilet', name: 'WC', category: 'Salle de bain', size: [0.4, 0.8, 0.65], color: '#fafafa', parts: [box([0, 0.2, 0.1], [0.38, 0.4, 0.45], { tint: true, mat: 'ceramic' }), box([0, 0.55, -0.2], [0.4, 0.5, 0.2], { tint: true, mat: 'ceramic' })] },
  { id: 'vanity', name: 'Meuble vasque', category: 'Salle de bain', size: [0.9, 0.85, 0.5], color: '#b12a2a', parts: [box([0, 0.4, 0], [0.9, 0.8, 0.5], { tint: true, mat: 'ceramic' }), box([0, 0.83, 0], [0.9, 0.05, 0.52], { color: '#fafafa' }), box([0, 1.5, -0.24], [0.8, 0.7, 0.02], { color: '#cfe0ea' })] },
  { id: 'towel_rad', name: 'Sèche-serviettes', category: 'Technique', size: [0.5, 1.2, 0.1], color: '#f2f2f2', parts: [...[0.4, 0.6, 0.8, 1.0, 1.2, 1.4].map((y) => box([0, y, 0], [0.5, 0.03, 0.03], { tint: true, mat: 'metal' })), box([-0.22, 0.9, 0], [0.03, 1.1, 0.03], { tint: true, mat: 'metal' }), box([0.22, 0.9, 0], [0.03, 1.1, 0.03], { tint: true, mat: 'metal' })] },
  { id: 'radiator', name: 'Radiateur', category: 'Technique', size: [0.8, 0.6, 0.1], color: '#f2f2f2', parts: [box([0, 0.45, 0], [0.8, 0.6, 0.08], { tint: true, mat: 'gloss' })] },
  // Bureau
  table('desk', 'Bureau', 'Bureau', 1.4, 0.7, 0.75, '#d8cfbf'),
  { id: 'office_chair', name: 'Chaise de bureau', category: 'Bureau', size: [0.6, 1.0, 0.6], color: '#222', parts: [cyl([0, 0.03, 0], [0.3, 0.04, 0.3], { color: '#333' }), cyl([0, 0.25, 0], [0.03, 0.45, 0.03], { color: '#555' }), box([0, 0.5, 0], [0.5, 0.08, 0.5], { tint: true }), box([0, 0.8, -0.22], [0.48, 0.55, 0.06], { tint: true })] },
  // a painter's corner: a rolling cabinet with a glass palette top, and a 1.40 m H-frame easel holding a canvas
  { id: 'taboret', name: 'Desserte d’artiste', category: 'Bureau', size: [0.62, 0.82, 0.46], color: '#a9855e', parts: [
    box([0, 0.43, 0], [0.62, 0.7, 0.46], { tint: true, mat: 'wood' }),
    box([0, 0.795, 0], [0.62, 0.01, 0.46], { color: '#dfe9f0', mat: 'glass' }),
    ...[0.2, 0.42, 0.64].flatMap((y) => [
      box([0, y, 0.235], [0.56, 0.19, 0.01], { color: 'rgba(0,0,0,0.15)' }),
      box([0, y + 0.04, 0.245], [0.16, 0.015, 0.015], { color: '#c0c0c0', mat: 'metal' }),
    ]),
    ...[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([sx, sz]) => cyl([sx * 0.26, 0.04, sz * 0.18], [0.03, 0.08, 0.03], { color: '#2b2b2b', mat: 'matte' })),
  ] },
  { id: 'easel', name: 'Chevalet de peintre', category: 'Bureau', size: [0.6, 1.4, 0.6], color: '#b98a5a', parts: [
    ...[-0.26, 0.26].flatMap((x) => [
      box([x, 0.025, 0], [0.05, 0.05, 0.6], { tint: true, mat: 'wood' }),      // feet
      box([x, 0.55, -0.05], [0.04, 1.0, 0.04], { tint: true, mat: 'wood' }),   // uprights
    ]),
    box([0, 0.1, -0.05], [0.56, 0.04, 0.04], { tint: true, mat: 'wood' }),
    box([0, 1.03, -0.05], [0.56, 0.04, 0.04], { tint: true, mat: 'wood' }),
    box([0, 0.72, -0.05], [0.05, 1.36, 0.035], { tint: true, mat: 'wood' }),   // mast, 1.40 m to its tip
    box([0, 0.6, 0], [0.56, 0.03, 0.09], { tint: true, mat: 'wood' }),         // canvas tray
    box([0, 1.33, -0.02], [0.12, 0.03, 0.05], { tint: true, mat: 'wood' }),    // top clamp
    box([0, 0.965, -0.015], [0.5, 0.7, 0.02], { color: '#f4f1e8', mat: 'fabric' }), // canvas
  ] },
  // Extérieur / technique
  { id: 'car', name: 'Voiture', category: 'Extérieur', size: [1.8, 1.5, 4.3], color: '#b8bcc2', parts: [box([0, 0.55, 0], [1.8, 0.6, 4.3], { tint: true, mat: 'gloss' }), box([0, 1.1, -0.2], [1.6, 0.5, 2.2], { color: '#25313f' }), ...[[-0.8, -1.4], [0.8, -1.4], [-0.8, 1.4], [0.8, 1.4]].map(([x, z]) => cyl([x, 0.32, z], [0.32, 0.22, 0.32], { color: '#111' }))].map((p) => (p.kind === 'cyl' ? { ...p, kind: 'cyl' as const } : p)) },
  { id: 'garden_table', name: 'Table de jardin', category: 'Extérieur', size: [1.4, 0.75, 0.8], color: '#6d7d8a', parts: [box([0, 0.73, 0], [1.4, 0.04, 0.8], { tint: true }), ...legs(1.4, 0.8, 0.71, 0.02, '#4a5560')] },
  { id: 'planter', name: 'Jardinière', category: 'Extérieur', size: [0.8, 0.5, 0.35], color: '#b5623a', parts: [box([0, 0.2, 0], [0.8, 0.4, 0.35], { tint: true }), box([0, 0.5, 0], [0.7, 0.3, 0.3], { color: '#3f8a3f', rough: 1 })] },
  { id: 'boiler', name: 'Chaudière', category: 'Technique', size: [0.6, 0.9, 0.5], color: '#e0e0e0', parts: [box([0, 1.2, 0], [0.6, 0.9, 0.5], { tint: true, mat: 'gloss' })] },
  { id: 'shelving', name: 'Étagère métal', category: 'Rangement', size: [0.9, 1.8, 0.4], color: '#8c8c8c', parts: [...[0.05, 0.5, 0.95, 1.4, 1.8].map((y) => box([0, y, 0], [0.9, 0.03, 0.4], { tint: true, mat: 'metal' })), ...legs(0.9, 0.4, 1.8, 0.015, '#666')] },
  // more of what a home holds
  {
    id: 'cot', name: 'Lit bébé', category: 'Chambre', size: [0.66, 0.9, 1.26], color: '#e9e1d3',
    parts: [box([0, 0.3, 0], [0.6, 0.12, 1.2], { color: '#f4f4f4', mat: 'fabric' }), ...[-0.31, 0.31].map((x) => box([x, 0.45, 0], [0.04, 0.9, 1.26], { tint: true, mat: 'wood' })),
      ...[-0.61, 0.61].flatMap((z) => [box([0, 0.86, z], [0.62, 0.05, 0.04], { tint: true, mat: 'wood' }), ...[-0.2, -0.1, 0, 0.1, 0.2].map((x) => cyl([x, 0.58, z], [0.012, 0.56, 0.012], { tint: true, mat: 'wood' }))])],
  },
  {
    id: 'bunk_bed', name: 'Lit superposé', category: 'Chambre', size: [0.97, 1.6, 2.06], color: '#c9d3e3',
    parts: [...[0.25, 1.25].flatMap((y) => [box([0, y, 0], [0.97, 0.08, 2.06], { color: '#b08a5e', mat: 'wood' }), box([0, y + 0.1, 0], [0.9, 0.14, 1.98], { tint: true, rough: 1, mat: 'fabric' })]),
      ...legs(0.97, 2.06, 1.6, 0.035, '#b08a5e'), box([0.45, 0.9, 0.7], [0.04, 1.4, 0.4], { color: '#b08a5e', mat: 'wood' })],
  },
  {
    id: 'sofa_corner', name: 'Canapé d’angle', category: 'Salon', size: [2.6, 0.8, 1.8], color: '#6b6f78',
    parts: [box([0, 0.2, -0.425], [2.6, 0.4, 0.95], { tint: true, mat: 'fabric' }), box([0.875, 0.2, 0.425], [0.85, 0.4, 0.95], { tint: true, mat: 'fabric' }),
      box([0, 0.55, -0.775], [2.6, 0.5, 0.25], { tint: true, mat: 'fabric' }), box([-1.2, 0.4, -0.425], [0.2, 0.3, 0.95], { tint: true, mat: 'fabric' }),
      box([-0.3, 0.46, -0.36], [1.6, 0.12, 0.6], { tint: true, rough: 1, mat: 'fabric' }), box([0.875, 0.46, 0.2], [0.75, 0.12, 1.3], { tint: true, rough: 1, mat: 'fabric' })],
  },
  { id: 'pouf', name: 'Pouf', category: 'Salon', size: [0.45, 0.42, 0.45], color: '#c58f5a', parts: [cyl([0, 0.21, 0], [0.225, 0.42, 0.225], { tint: true, rough: 1, mat: 'fabric' })] },
  { id: 'console', name: 'Console', category: 'Rangement', size: [1.0, 0.8, 0.35], color: '#8a6a4a', parts: [box([0, 0.78, 0], [1.0, 0.04, 0.35], { tint: true, mat: 'wood' }), box([0, 0.15, 0], [0.96, 0.02, 0.31], { tint: true, mat: 'wood' }), ...legs(1.0, 0.35, 0.76, 0.02, '#2b2b2b', 'metal')] },
  cabinet('shoe_cabinet', 'Meuble à chaussures', 'Rangement', 0.8, 1.0, 0.3, '#e8e2d6', 2),
  { id: 'bench', name: 'Banc d’entrée', category: 'Rangement', size: [1.0, 0.45, 0.35], color: '#a9855e', parts: [box([0, 0.43, 0], [1.0, 0.04, 0.35], { tint: true, mat: 'wood' }), box([0, 0.12, 0], [0.96, 0.02, 0.31], { tint: true, mat: 'wood' }), ...legs(1.0, 0.35, 0.41, 0.02)] },
  { id: 'coat_rack', name: 'Porte-manteau', category: 'Rangement', size: [0.5, 1.8, 0.5], color: '#3a2a1a', parts: [cyl([0, 0.02, 0], [0.22, 0.04, 0.22], { tint: true, mat: 'wood' }), cyl([0, 0.9, 0], [0.025, 1.8, 0.025], { tint: true, mat: 'wood' }), box([0, 1.7, 0], [0.4, 0.03, 0.03], { tint: true, mat: 'wood' }), box([0, 1.7, 0], [0.03, 0.03, 0.4], { tint: true, mat: 'wood' })] },
  { id: 'bar_stool', name: 'Tabouret de bar', category: 'Cuisine', size: [0.4, 0.75, 0.4], color: '#2b2b2b', parts: [cyl([0, 0.73, 0], [0.18, 0.05, 0.18], { tint: true, mat: 'fabric' }), cyl([0, 0.36, 0], [0.025, 0.7, 0.025], { color: '#9a9a9a', mat: 'metal' }), cyl([0, 0.01, 0], [0.2, 0.02, 0.2], { color: '#9a9a9a', mat: 'metal' })] },
  { id: 'dishwasher', name: 'Lave-vaisselle', category: 'Cuisine', size: [0.6, 0.85, 0.6], color: '#f2f2f2', parts: [box([0, 0.425, 0], [0.6, 0.85, 0.6], { tint: true, mat: 'gloss' }), box([0, 0.78, 0.305], [0.56, 0.06, 0.01], { color: '#2b2b2b', mat: 'screen' })] },
  { id: 'oven_tower', name: 'Colonne four', category: 'Cuisine', size: [0.6, 2.1, 0.6], color: '#e8e8e8', parts: [box([0, 1.05, 0], [0.6, 2.1, 0.6], { tint: true, mat: 'wood' }), box([0, 1.0, 0.305], [0.56, 0.58, 0.01], { color: '#1a1a1a', mat: 'glass' }), box([0, 1.45, 0.305], [0.56, 0.38, 0.01], { color: '#1a1a1a', mat: 'glass' })] },
  { id: 'dryer', name: 'Sèche-linge', category: 'Technique', size: [0.6, 0.85, 0.6], color: '#f2f2f2', parts: [box([0, 0.425, 0], [0.6, 0.85, 0.6], { tint: true, mat: 'gloss' }), cyl([0, 0.45, 0.305], [0.18, 0.01, 0.18], { color: '#9aa3ad', mat: 'glass' })] },
]

export const CATALOG: Record<string, CatalogEntry> = Object.fromEntries(CATALOG_LIST.map((e) => [e.id, e]))
export const CATEGORIES: Category[] = [...new Set(CATALOG_LIST.map((e) => e.category))]

/** dataTransfer type of a catalogue entry dragged onto the plan or the 3D view */
export const DRAG_TYPE = 'application/x-crib-catalog'

/** Imported models join the catalogue as `model:<id>`, so every check, list, layout and export
 *  treats them like any other piece; the parts are a box of the model's size until it loads. */
export function syncModels(models: Record<string, { name: string; file: string; size: [number, number, number] }> = {}, keep = false) {
  // keep: add only (the MCP server serves several projects at once; model ids never collide)
  if (!keep) for (const k of Object.keys(CATALOG)) if (k.startsWith('model:') && !models[k.slice(6)]) delete CATALOG[k]
  for (const [id, m] of Object.entries(models)) {
    CATALOG[`model:${id}`] = { id: `model:${id}`, name: m.name, category: 'Mes modèles', size: m.size, color: '#a7adb7', glb: m.file, parts: [box([0, m.size[1] / 2, 0], m.size, { tint: true })] }
  }
}
