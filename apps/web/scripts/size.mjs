// Bundle budget: what a first visit downloads before the app can draw, gzipped. Fails CI when the
// entry grows past the budget, so "fast to open" stays a checked fact rather than a hope.
// Run after `pnpm build`: node scripts/size.mjs
import { readFileSync, readdirSync } from 'node:fs'
import { gzipSync } from 'node:zlib'

const BUDGET_KB = Number(process.env.CRIB_BUDGET_KB ?? 160)
const dist = new URL('../dist/', import.meta.url)
const html = readFileSync(new URL('index.html', dist), 'utf8')
const gz = (f) => gzipSync(readFileSync(new URL(f, dist))).length / 1024
const local = (u) => u.replace(/^.*?assets\//, 'assets/')

// what index.html loads up front: the entry, its preloaded imports, the stylesheet
const first = [...html.matchAll(/(?:src|href)="([^"]+\.(?:js|css))"/g)].map((m) => local(m[1]))
const rows = first.map((f) => [f, gz(f)])
const total = rows.reduce((a, [, k]) => a + k, 0)
const lazy = readdirSync(new URL('assets/', dist)).filter((f) => f.endsWith('.js') && !first.includes(`assets/${f}`))
  .map((f) => [`assets/${f}`, gz(`assets/${f}`)]).sort((a, b) => b[1] - a[1])

console.log('first load (gzip):')
for (const [f, k] of rows) console.log(`  ${k.toFixed(1).padStart(7)} kB  ${f}`)
console.log(`  ${total.toFixed(1).padStart(7)} kB  total (budget ${BUDGET_KB} kB)`)
console.log(`lazy chunks: ${lazy.length}, largest:`)
for (const [f, k] of lazy.slice(0, 6)) console.log(`  ${k.toFixed(1).padStart(7)} kB  ${f}`)
if (total > BUDGET_KB) { console.error(`over budget by ${(total - BUDGET_KB).toFixed(1)} kB`); process.exit(1) }
