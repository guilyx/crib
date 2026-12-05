// Builds every brand file from the two masters in docs/brand: mark.svg (the house) and
// wordmark.svg ("crib" set in Bricolage Grotesque ExtraBold, outlined to paths).
//
//   NODE_PATH=<dir holding playwright> node apps/web/scripts/brand-assets.mjs
//
// Writes the app icons into apps/web/public and the logos and social card into docs/brand.
import { createRequire } from 'node:module'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const { chromium } = createRequire(import.meta.url)('playwright')
const root = join(dirname(fileURLToPath(import.meta.url)), '../../..')
const brand = join(root, 'docs/brand')
const pub = join(root, 'apps/web/public')
const fonts = join(root, 'apps/web/node_modules/@fontsource-variable')
mkdirSync(pub, { recursive: true })

const INK = '#0F1115'
const PAPER = '#E8EAF0'
const mark = readFileSync(join(brand, 'mark.svg'), 'utf8')
const glyph = mark.replace(/<rect[^>]*\/>/, '').replace(/<\/?svg[^>]*>/g, '').trim() // the house, no tile
const wm = readFileSync(join(brand, 'wordmark.svg'), 'utf8')
const [wx, wy, ww, wh] = wm.match(/viewBox="([^"]+)"/)[1].split(' ').map(Number)
const wordPath = wm.match(/<path d="([^"]+)"/)[1]

// mark + wordmark on one line; the word is 44 units tall next to the 64-unit mark
function logo(textColor) {
  const s = 44 / wh
  const width = Math.ceil(78 + ww * s)
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} 64" width="${width * 2}" height="128">
${mark.replace(/<svg[^>]*>/, '<g>').replace('</svg>', '</g>')}
<g transform="translate(78 10) scale(${s.toFixed(5)}) translate(${-wx} ${-wy})"><path fill="${textColor}" d="${wordPath}"/></g>
</svg>
`
}
writeFileSync(join(brand, 'logo-on-dark.svg'), logo(PAPER))
writeFileSync(join(brand, 'logo-on-light.svg'), logo(INK))
writeFileSync(join(pub, 'favicon.svg'), mark)

// a square icon: the house on ink, scaled inside the canvas (maskable icons keep a safe margin)
const icon = (scale, rounded) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
<rect width="64" height="64" ${rounded ? 'rx="15"' : ''} fill="${INK}"/>
<g transform="translate(32 32) scale(${scale}) translate(-32 -32)">${glyph}</g></svg>`
const svgPage = (svg) => `<!doctype html><body style="margin:0;background:transparent">${svg.replace('<svg ', '<svg style="width:100vw;height:100vh;display:block" ')}</body>`

const face = (family, file) => `@font-face{font-family:'${family}';src:url('${pathToFileURL(join(fonts, file))}') format('woff2');font-weight:100 900}`
const css = `${face('Bricolage', 'bricolage-grotesque/files/bricolage-grotesque-latin-standard-normal.woff2')}
${face('Inter', 'inter/files/inter-latin-wght-normal.woff2')}`

// social preview (GitHub recommends 1280×640): what it is, in one line, beside the plan editor
const plan = pathToFileURL(join(root, 'docs/shot-plan.png'))
const social = `<!doctype html><html><head><style>${css}
body{margin:0;width:1280px;height:640px;background:${INK};color:${PAPER};font-family:Inter;overflow:hidden;position:relative}
.grid{position:absolute;inset:0;background-image:linear-gradient(#1b1f27 1px,transparent 1px),linear-gradient(90deg,#1b1f27 1px,transparent 1px);background-size:32px 32px;opacity:.9}
.left{position:absolute;left:80px;top:0;bottom:0;width:560px;display:flex;flex-direction:column;justify-content:center;align-items:flex-start;gap:28px}
h1{font-family:Bricolage;font-weight:800;font-size:64px;line-height:1.02;letter-spacing:-.02em;margin:0}
h1 em{font-style:normal;color:#F5B942}
p{margin:0;font-size:26px;line-height:1.4;color:#9AA3B2}
.tag{font-size:18px;color:#9AA3B2;letter-spacing:.04em}
.shot{position:absolute;right:-40px;top:70px;width:640px;height:500px;border-radius:22px;border:1px solid #2A2F3A;
  background:url('${plan}') -400px -110px / 1440px auto no-repeat, #0f1115;box-shadow:0 30px 80px rgba(0,0,0,.6)}
</style></head><body><div class="grid"></div>
<div class="left">${logo(PAPER).replace(/width="\d+" height="\d+"/, 'height="64"')}
<h1>Draw your home.<br>Furnish it.<br><em>Walk through it.</em></h1>
<p>Plans, furniture and photoreal renders, on your own machine.</p>
<div class="tag">OPEN SOURCE · NO ACCOUNT · NO CLOUD</div></div>
<div class="shot"></div></body></html>`

const browser = await chromium.launch()
// pages are loaded from files, not setContent: an about:blank page may not read file:// fonts and images
const tmp = mkdtempSync(join(tmpdir(), 'crib-brand-'))
let n = 0
async function shoot(html, out, w, h, transparent = true) {
  const page = await browser.newPage({ viewport: { width: w, height: h } })
  const file = join(tmp, `${n++}.html`)
  writeFileSync(file, html)
  await page.goto(pathToFileURL(file).href, { waitUntil: 'load' })
  await page.evaluate(() => document.fonts.ready)
  await page.screenshot({ path: out, omitBackground: transparent })
  await page.close()
  console.log('wrote', out.replace(root + '/', ''))
}
await shoot(svgPage(icon(1, true)), join(pub, 'icon-192.png'), 192, 192)
await shoot(svgPage(icon(1, true)), join(pub, 'icon-512.png'), 512, 512)
await shoot(svgPage(icon(0.8, false)), join(pub, 'icon-maskable-512.png'), 512, 512, false)
await shoot(svgPage(icon(0.86, false)), join(pub, 'apple-touch-icon.png'), 180, 180, false)
await shoot(social, join(brand, 'social-card.png'), 1280, 640, false)
await browser.close()
rmSync(tmp, { recursive: true, force: true })
