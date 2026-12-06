import { describe, expect, it } from 'vitest'
import { ifcGuid, toDXF, toIFC, toSVG } from './cad'
import type { Design, HousePlan, Level, Wall } from './types'

// Ground floor: an 8 × 5 m box split in two rooms by a partition with a door; a window in the front.
// First floor: one wall and a sofa. Six walls, one door, one window, two rooms, two pieces, two levels.
const wall = (id: string, from: [number, number], to: [number, number], exterior = true): Wall => ({ id, from, to, thickness: 0.2, exterior })
const level = (id: string, name: string, elevation: number, extra: Partial<Level>): Level =>
  ({ id, name, elevation, height: 2.5, slab: 0.2, rooms: [], walls: [], openings: [], ...extra })
const plan = {
  id: 'test', name: 'Maison test', units: 'm',
  levels: [
    level('l0', 'RDC', 0, {
      walls: [wall('back', [0, 0], [8, 0]), wall('east', [8, 0], [8, 5]), wall('front', [8, 5], [0, 5]), wall('west', [0, 5], [0, 0]), wall('mid', [4, 0], [4, 5], false)],
      openings: [
        { id: 'd1', wall: 'mid', type: 'door', offset: 2.5, width: 0.9, height: 2.1, sill: 0 },
        { id: 'w1', wall: 'front', type: 'window', offset: 2, width: 1.2, height: 1.2, sill: 0.9, exterior: true },
      ],
      rooms: [
        { id: 'a', name: 'Salon', type: 'living', polygon: [[0, 0], [4, 0], [4, 5], [0, 5]], floor: 'parquet', wallColor: '#fff', ceiling: true },
        { id: 'b', name: 'Chambre', type: 'bedroom', polygon: [[4, 0], [8, 0], [8, 5], [4, 5]], floor: 'parquet', wallColor: '#fff', ceiling: true },
      ],
    }),
    level('l1', 'Étage', 2.7, { walls: [wall('top', [0, 0], [8, 0])] }),
  ],
} as unknown as HousePlan
const design: Design = {
  version: 1, rooms: { b: { name: 'Chambre de sœur' } }, scenes: {}, walls: {}, addedWalls: [], openings: {}, addedOpenings: [],
  items: [
    { id: 'i1', catalog: 'bed_double', level: 'l0', position: [6, 0, 2.5], rotationY: 0, scale: [1, 1, 1] },
    { id: 'i2', catalog: 'sofa_3', level: 'l1', position: [3, 2.7, 2], rotationY: Math.PI / 2, scale: [1, 1, 1], name: 'Canapé' },
  ],
}

type Ent = { type: string; layer: string; g: [number, string][] }
/** Group-code pairs of a DXF file, and the ENTITIES section split into entities. */
function parseDXF(dxf: string) {
  const l = dxf.split(/\r\n/)
  const pairs: [number, string][] = []
  for (let i = 0; i + 1 < l.length; i += 2) pairs.push([Number(l[i]), l[i + 1]])
  const ents: Ent[] = []
  const start = pairs.findIndex(([c, v]) => c === 2 && v === 'ENTITIES')
  for (let i = start + 1; i < pairs.length && !(pairs[i][0] === 0 && pairs[i][1] === 'ENDSEC'); i++) {
    const [c, v] = pairs[i]
    if (c === 0) ents.push({ type: v, layer: '', g: [] })
    else { if (c === 8) ents.at(-1)!.layer = v; ents.at(-1)!.g.push([c, v]) }
  }
  return { pairs, ents }
}
const val = (e: Ent, code: number) => Number(e.g.find(([c]) => c === code)?.[1])

describe('toDXF', () => {
  const dxf = toDXF(plan, design)
  const { pairs, ents } = parseDXF(dxf)
  const count = (type: string, layer: string) => ents.filter((e) => e.type === type && e.layer === layer).length
  /** Vertices of each polyline on a layer, as [x, y] lists. */
  const polys = (layer: string) => {
    const out: [number, number][][] = []
    let cur: [number, number][] | null = null
    for (const e of ents) {
      if (e.type === 'POLYLINE') cur = e.layer === layer ? [] : null
      else if (e.type === 'VERTEX' && cur) cur.push([val(e, 10), val(e, 20)])
      else if (e.type === 'SEQEND' && cur) { out.push(cur); cur = null }
    }
    return out
  }

  it('is a complete R12 file', () => {
    for (const s of ['HEADER', 'TABLES', 'ENTITIES']) expect(pairs.some(([c, v]) => c === 2 && v === s)).toBe(true)
    expect(pairs.find(([c]) => c === 1)?.[1]).toBe('AC1009')
    expect(pairs.at(-1)).toEqual([0, 'EOF'])
    expect(dxf).toMatch(/^[\x20-\x7e\xa0-\xff\r\n]*$/) // one byte per character (code page 1252)
    const layers = pairs.filter(([c], i) => c === 2 && pairs[i - 1]?.[1] === 'LAYER').map(([, v]) => v)
    expect(layers).toEqual(['0', 'WALLS', 'DOORS', 'WINDOWS', 'ROOMS', 'FURNITURE', 'DIMENSIONS', 'TITLES'])
  })

  it('draws wall pieces with gaps at openings, openings, rooms and furniture', () => {
    // 4 plain walls + front and partition each split in two by their opening
    expect(count('POLYLINE', 'WALLS')).toBe(8)
    expect(count('POLYLINE', 'DOORS')).toBe(1)
    expect(count('POLYLINE', 'WINDOWS')).toBe(1)
    expect(count('LINE', 'WINDOWS')).toBe(1) // glass line
    expect(count('POLYLINE', 'ROOMS')).toBe(2)
    expect(count('TEXT', 'ROOMS')).toBe(4)
    expect(count('POLYLINE', 'FURNITURE')).toBe(2)
    expect(count('TEXT', 'FURNITURE')).toBe(2)
    expect(count('TEXT', 'TITLES')).toBe(2)
    expect(ents.filter((e) => e.type === 'POLYLINE').every((e) => val(e, 70) === 1)).toBe(true)
    expect(ents.filter((e) => e.type === 'POLYLINE').length).toBe(ents.filter((e) => e.type === 'SEQEND').length)
    const texts = ents.filter((e) => e.type === 'TEXT').map((e) => e.g.find(([c]) => c === 1)![1])
    expect(texts).toEqual(expect.arrayContaining(['Salon', 'Chambre de s\\U+0153ur', '20.00 m²', 'Canapé', 'Étage', '8.20']))
  })

  it('draws the door swing as a quarter circle the width of the door', () => {
    const arcs = ents.filter((e) => e.type === 'ARC')
    expect(arcs).toHaveLength(1)
    expect(arcs[0].layer).toBe('DOORS')
    expect(val(arcs[0], 40)).toBeCloseTo(0.9)
    expect((val(arcs[0], 51) - val(arcs[0], 50) + 360) % 360).toBeCloseTo(90)
    // hinge on the partition, at the door's first jamb (plan y 2.05 → CAD y −2.05)
    expect(val(arcs[0], 20)).toBeCloseTo(-2.05)
  })

  it('flips y and puts the second level to the right', () => {
    const [salon] = polys('ROOMS')
    expect(salon).toEqual([[0, 0], [4, 0], [4, -5], [0, -5]])
    const walls = polys('WALLS')
    const groundRight = Math.max(...walls.slice(0, 7).flat().map((p) => p[0]))
    const upper = walls[7]
    const ux = upper.map((p) => p[0])
    expect(Math.min(...ux)).toBeGreaterThan(groundRight + 2) // 2 m gap, plus the room for its dimension
    expect(Math.max(...ux) - Math.min(...ux)).toBeCloseTo(8)
    // the sofa, turned a quarter, shows its 0.95 m depth along x
    const sofa = polys('FURNITURE')[1]
    const xs = sofa.map((p) => p[0]), ys = sofa.map((p) => p[1])
    expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(0.95)
    expect((Math.max(...ys) + Math.min(...ys)) / 2).toBeCloseTo(-2)
  })
})

describe('toIFC', () => {
  const now = new Date('2026-12-06T10:00:00Z')
  const ifc = toIFC(plan, design, { author: 'Test', now })
  const n = (type: string) => (ifc.match(new RegExp(`=${type}\\(`, 'g')) ?? []).length

  it('is an IFC4 STEP file', () => {
    expect(ifc.startsWith('ISO-10303-21;\nHEADER;')).toBe(true)
    expect(ifc).toContain("FILE_SCHEMA(('IFC4'));")
    expect(ifc).toContain("FILE_NAME('test.ifc','2026-12-06T10:00:00',('Test')")
    expect(ifc.trimEnd().endsWith('END-ISO-10303-21;')).toBe(true)
    expect(ifc).toMatch(/^[\x20-\x7e\n]*$/)
  })

  it('has the spatial tree and one element per wall, opening, room and piece', () => {
    expect(n('IFCPROJECT')).toBe(1)
    expect(n('IFCSITE')).toBe(1)
    expect(n('IFCBUILDING')).toBe(1)
    expect(n('IFCBUILDINGSTOREY')).toBe(2)
    expect(ifc).toContain("'\\X2\\00C9\\X0\\tage'") // Étage
    expect(ifc).toMatch(/IFCBUILDINGSTOREY\([^;]*,2\.7\);/)
    expect(n('IFCWALL')).toBe(6)
    expect(n('IFCOPENINGELEMENT')).toBe(2)
    expect(n('IFCRELVOIDSELEMENT')).toBe(2)
    expect(n('IFCRELFILLSELEMENT')).toBe(2)
    expect(n('IFCDOOR')).toBe(1)
    expect(n('IFCWINDOW')).toBe(1)
    expect(n('IFCSPACE')).toBe(2)
    expect(n('IFCSLAB')).toBe(2)
    expect(n('IFCFURNITURE')).toBe(2)
    expect(n('IFCRELCONTAINEDINSPATIALSTRUCTURE')).toBe(2)
    expect(ifc).toContain("'Chambre de s\\X2\\0153\\X0\\ur'")
    expect(ifc).toContain('IFCSIUNIT(*,.LENGTHUNIT.,$,.METRE.)')
  })

  it('numbers entities 1..N and only references defined ones', () => {
    const defined = [...ifc.matchAll(/^#(\d+)=/gm)].map((m) => Number(m[1]))
    expect(defined).toEqual(defined.map((_, i) => i + 1))
    const refs = [...ifc.matchAll(/=.*$/gm)].flatMap((m) => [...m[0].matchAll(/#(\d+)/g)].map((r) => Number(r[1])))
    expect(refs.every((r) => r >= 1 && r <= defined.length)).toBe(true)
  })

  it('writes unique, valid, stable GlobalIds', () => {
    const ids = [...ifc.matchAll(/^#\d+=IFC\w+\('([^']*)',#\d+,/gm)].map((m) => m[1])
    expect(ids.length).toBeGreaterThan(25)
    for (const id of ids) expect(id).toMatch(/^[0-3][0-9A-Za-z_$]{21}$/)
    expect(new Set(ids).size).toBe(ids.length)
    expect(toIFC(plan, design, { author: 'Test', now })).toBe(ifc)
    expect(ifcGuid('a')).not.toBe(ifcGuid('b'))
  })
})

describe('SVG plan', () => {
  const svg = toSVG(plan, design, 'l0')
  const doc = new DOMParser().parseFromString(svg, 'image/svg+xml')

  it('is well-formed and sized at 1:50', () => {
    expect(doc.querySelector('parsererror')).toBeNull()
    const root = doc.documentElement
    const [, , w, h] = root.getAttribute('viewBox')!.split(' ').map(Number)
    expect(root.getAttribute('width')).toBe(`${Number((w * 20).toFixed(3))}mm`)
    expect(root.getAttribute('height')).toBe(`${Number((h * 20).toFixed(3))}mm`)
    expect(w).toBeGreaterThan(8) // the 8 m house fits, with a margin and the dimension lines
  })

  it('draws walls with the door and window cut out, a swing, rooms and furniture', () => {
    const fills = [...doc.querySelectorAll('path')].map((p) => p.getAttribute('fill'))
    // 4 outer walls (the front one in two pieces round the window) + the partition in two round the door
    expect(fills.filter((f) => f === '#1d1f24').length).toBe(7)
    expect(svg).toMatch(/A0\.9 0\.9 0 0 [01] /) // the door's swing, its leaf as radius
    const texts = [...doc.querySelectorAll('text')].map((t) => t.textContent)
    expect(texts).toContain('Salon')
    expect(texts).toContain('Chambre de sœur') // the name given in the design wins
    expect(texts).toContain('20.00 m²')
    expect(texts).toContain('8.20') // overall width, outside face to outside face
  })

  it('escapes what it writes as text', () => {
    const odd = { ...design, rooms: { b: { name: 'R&D <atelier>' } } } as Design
    const d = new DOMParser().parseFromString(toSVG(plan, odd, 'l0'), 'image/svg+xml')
    expect([...d.querySelectorAll('text')].map((t) => t.textContent)).toContain('R&D <atelier>')
  })

  it('gives an empty sheet, not an error, for a missing level', () => {
    expect(toSVG(plan, design, 'nope')).toContain('<svg')
  })
})
