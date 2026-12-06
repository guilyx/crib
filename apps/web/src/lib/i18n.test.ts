import { describe, expect, it } from 'vitest'
import { isTranslated } from './i18n'
import { CATALOG_LIST, CATEGORIES } from './catalog'

// the dictionaries that load with their features
import.meta.glob('./i18n.*.ts', { eager: true })
// every source file, as text (Vite's glob import: no file-system code needed)
const sources = import.meta.glob<string>(['../**/*.{ts,tsx}', '!../**/*.test.ts'], { query: '?raw', import: 'default', eager: true })

// t('literal') / tk('literal') calls, first argument only
const CALL = /\btk?\(\s*(['"])((?:\\.|(?!\1).)*)\1/g

describe('i18n', () => {
  it('scans the sources', () => {
    expect(Object.keys(sources).length).toBeGreaterThan(20)
  })

  it('every string passed to t() or tk() has an English translation', () => {
    const missing: string[] = []
    for (const [file, text] of Object.entries(sources)) {
      for (const m of text.matchAll(CALL)) {
        const key = m[2].replace(/\\(['"\\])/g, '$1')
        if (!isTranslated(key)) missing.push(`${file.slice(3)}: ${key}`)
      }
    }
    expect(missing).toEqual([])
  })

  it('every catalog piece and category has an English name', () => {
    const missing = [...CATALOG_LIST.map((e) => e.name), ...CATEGORIES].filter((k) => !isTranslated(k))
    expect(missing).toEqual([])
  })
})
