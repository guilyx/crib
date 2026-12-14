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
export type Category = 'Chambre' | 'Salon' | 'Salle à manger' | 'Cuisine' | 'Salle de bain' | 'Rangement' | 'Bureau' | 'Déco' | 'Extérieur' | 'Technique' | 'Mes modèles'
export interface CatalogEntry {
  id: string
  name: string
  category: Category
  size: [number, number, number] // w,h,d footprint for placement/snapping
  color: string
  parts: Part[]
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
  { id: 'floor_lamp', name: 'Lampadaire', category: 'Déco', size: [0.4, 1.7, 0.4], color: '#f1e3c0', parts: [cyl([0, 0.02, 0], [0.15, 0.03, 0.15], { color: '#222' }), cyl([0, 0.8, 0], [0.015, 1.5, 0.015], { color: '#222' }), cyl([0, 1.55, 0], [0.2, 0.3, 0.2], { tint: true, mat: 'metal' })] },
  { id: 'mirror', name: 'Miroir sur pied', category: 'Déco', size: [0.5, 1.6, 0.05], color: '#c9d9e6', parts: [box([0, 0.8, 0], [0.5, 1.6, 0.03], { color: '#3a2a1a' }), box([0, 0.8, 0.017], [0.44, 1.5, 0.005], { tint: true, mat: 'metal', rough: 0.05 })] },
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
