import { describe, expect, it } from 'vitest'
import { sheetHTML } from './sheet'
import { sampleDesign, samplePlan } from './sample'

describe('project sheet', () => {
  const plan = samplePlan('s', 'Maison <test>')
  const design = sampleDesign()
  const html = sheetHTML(plan, design, { date: new Date(2026, 11, 6), view: 'data:image/jpeg;base64,AAAA' })
  const doc = new DOMParser().parseFromString(html, 'text/html')

  it('has the project, one plan per level, the view and the furniture', () => {
    expect(doc.title).toBe('Maison <test>')
    expect(doc.querySelector('h1')!.textContent).toBe('Maison <test>')
    const drawn = plan.levels.filter((l) => l.walls.length || l.rooms.length)
    expect(doc.querySelectorAll('section.level svg').length).toBe(drawn.length)
    expect(doc.querySelector('img.view')!.getAttribute('src')).toMatch(/^data:image\/jpeg/)
    const rows = doc.querySelectorAll('section.list tbody tr')
    expect(rows.length).toBeGreaterThan(5)
    expect(doc.body.textContent).toContain('2026')
  })

  it('adds up the prices', () => {
    const total = doc.querySelector('tfoot td.n')!.textContent!
    const cells = [...doc.querySelectorAll('tbody td.n:last-child')].map((td) => td.textContent!)
    const num = (s: string) => Number(s.replace(/[^\d]/g, '')) || 0
    expect(num(total)).toBeGreaterThan(0)
    expect(cells.reduce((a, c) => a + num(c), 0)).toBe(num(total))
  })

  it('leaves out the view and the list when there are none', () => {
    const bare = new DOMParser().parseFromString(sheetHTML(plan, { ...design, items: [] }), 'text/html')
    expect(bare.querySelector('img.view')).toBeNull()
    expect(bare.querySelector('section.list')).toBeNull()
  })

  it('makes links only of web addresses', () => {
    const items = design.items.slice(0, 2).map((it, i) => ({ ...it, link: i ? 'javascript:alert(1)' : 'https://shop.example/sofa?a=1&b=2' }))
    const d = new DOMParser().parseFromString(sheetHTML(plan, { ...design, items }), 'text/html')
    const hrefs = [...d.querySelectorAll('a')].map((a) => a.getAttribute('href'))
    expect(hrefs).toEqual(['https://shop.example/sofa?a=1&b=2'])
  })
})
