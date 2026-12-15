import { describe, expect, it } from 'vitest'
import { budget, inventory, inventoryCSV } from './inventory'
import { PRICES } from './prices'
import { CATALOG_LIST } from './catalog'
import type { Design, DesignItem, HousePlan } from './types'

const square = (x: number): [number, number][] => [[x, 0], [x + 4, 0], [x + 4, 4], [x, 4]]
const plan = {
  id: 'p', name: 'P', levels: [{
    id: 'l0', name: 'RDC', elevation: 0, height: 2.5, slab: 0.2, walls: [], openings: [],
    rooms: [
      { id: 'a', name: 'Salon', type: 'living', polygon: square(0), floor: 'parquet', wallColor: '#fff', ceiling: true },
      { id: 'b', name: 'Chambre', type: 'bedroom', polygon: square(4), floor: 'parquet', wallColor: '#fff', ceiling: true },
    ],
  }],
} as unknown as HousePlan

const entry = CATALOG_LIST[0]
const item = (id: string, x: number, extra: Partial<DesignItem> = {}): DesignItem =>
  ({ id, catalog: entry.id, level: 'l0', position: [x, 0, 2], rotationY: 0, scale: [1, 1, 1], ...extra })
const design = (items: DesignItem[]): Design =>
  ({ version: 1, items, rooms: { b: { name: 'Chambre bleue' } }, scenes: {}, walls: {}, addedWalls: [], openings: {}, addedOpenings: [] })

describe('furniture list', () => {
  it('counts identical pieces in a room and keeps rooms apart', () => {
    const rows = inventory(plan, design([item('1', 1), item('2', 2), item('3', 6)]))
    expect(rows.map((r) => [r.room, r.qty])).toEqual([['Chambre bleue', 1], ['Salon', 2]])
  })
  it('keeps a recoloured or resized piece on its own line', () => {
    const rows = inventory(plan, design([item('1', 1), item('2', 2, { color: '#ff0000' }), item('3', 3, { scale: [2, 1, 1] })]))
    expect(rows).toHaveLength(3)
    expect(rows.find((r) => r.width === entry.size[0] * 2)).toBeTruthy()
  })
  it('writes CSV that spreadsheets open: BOM, header, quoted cells', () => {
    const csv = inventoryCSV([{ level: 'RDC', room: 'Salon, "grand"', item: 'Chaise', qty: 2, width: 0.45, depth: 0.5, height: 0.9, color: '#aaa', price: 80, link: '' }])
    expect(csv.startsWith('﻿')).toBe(true)
    expect(csv.split('\r\n')[1]).toBe('RDC,"Salon, ""grand""",Chaise,2,0.45,0.5,0.9,#aaa,80,160,,')
    expect(csv.split('\r\n')[2]).toBe(',,Total,2,,,,,,160,,')
  })
  it('groups the list by shop, pieces without a link last', () => {
    const row = (item: string, price: number, link: string) => ({ level: 'RDC', room: 'Salon', item, qty: 1, width: 1, depth: 1, height: 1, color: '#aaa', price, link })
    const got = budget([row('a', 10, ''), row('b', 20, 'https://www.ikea.com/x'), row('c', 30, 'https://ikea.com/y'), row('d', 5, 'https://shop.example/z')]).shops
    expect(got.map((s) => [s.shop, s.total])).toEqual([['ikea.com', 50], ['shop.example', 5], ['', 10]])
  })

  it('prices pieces from the catalogue unless the user knows better, and adds them up per room', () => {
    const rows = inventory(plan, design([item('1', 1), item('2', 2), item('3', 6, { price: 999, link: 'https://shop.example/bed' })]))
    expect(rows.find((r) => r.room === 'Salon')).toMatchObject({ qty: 2, price: PRICES[entry.id] })
    expect(rows.find((r) => r.room === 'Chambre bleue')).toMatchObject({ price: 999, link: 'https://shop.example/bed' })
    const b = budget(rows)
    expect(b.total).toBe(PRICES[entry.id] * 2 + 999)
    expect(b.rooms[0]).toEqual(['Chambre bleue', 999])
  })
  it('has a price for every piece of the catalogue', () => {
    expect(CATALOG_LIST.filter((e) => e.id !== 'car' && !(e.id in PRICES)).map((e) => e.id)).toEqual([])
  })
})

describe('catalogue prices', () => {
  it('has an estimate for every piece, so a budget is never silently short', () => {
    // the car stands in the garage for scale: it is not on the shopping list
    expect(CATALOG_LIST.filter((e) => !(PRICES[e.id] > 0)).map((e) => e.id)).toEqual(['car'])
  })
})
