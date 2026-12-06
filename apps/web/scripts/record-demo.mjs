// Records docs/demo-app.mp4: the app used the way a person would, from an empty project to a
// furnished, rendered home, then an agent building a flat over MCP. Frame by frame, so it looks
// the same on a laptop without a GPU.
//
//   pnpm build && pnpm build:mcp
//   NODE_PATH=<dir holding playwright> node apps/web/scripts/record-demo.mjs [out.mp4] [--preview]
//
// It starts its own API on a throwaway data folder (port 8790), so your projects are never read
// or written. Needs uv and ffmpeg. --preview records at 3 frames a second, to check the script.
import { createRequire } from 'node:module'
import { spawn } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const { chromium } = createRequire(import.meta.url)('playwright')
const here = dirname(fileURLToPath(import.meta.url))
const root = join(here, '../../..')
const args = process.argv.slice(2)
const preview = args.includes('--preview')
const out = args.find((a) => !a.startsWith('--')) ?? join(root, 'docs/demo-app.mp4')
const FPS = preview ? 3 : 15
const W = 1440, H = 810
const PORT = 8790
const URL = `http://127.0.0.1:${PORT}`

// ---- a private API ------------------------------------------------------------------------
const data = mkdtempSync(join(tmpdir(), 'crib-demo-'))
const api = spawn('uv', ['run', 'crib-api'], {
  cwd: join(root, 'backend'),
  env: { ...process.env, CRIB_DATA: data, CRIB_PORT: String(PORT), CRIB_HOST: '127.0.0.1' },
  stdio: 'ignore',
  detached: true,
})
const stopApi = () => { try { process.kill(-api.pid, 'SIGTERM') } catch { /* already gone */ } }
process.on('exit', () => { stopApi(); rmSync(data, { recursive: true, force: true }) })
for (let i = 0; ; i++) {
  try { if ((await fetch(`${URL}/api/houses`)).ok) break } catch { /* not up yet */ }
  if (i > 120) throw new Error('the API did not start')
  await new Promise((r) => setTimeout(r, 500))
}

// ---- an agent: the MCP server Claude, Cursor or your own chat would start, on stdio -----------
function mcpClient() {
  const proc = spawn('node', [join(here, '../dist-mcp/crib-mcp.mjs')], { env: { ...process.env, CRIB_URL: URL }, stdio: ['pipe', 'pipe', 'ignore'] })
  process.on('exit', () => proc.kill())
  const waiting = new Map()
  let n = 0, buf = ''
  proc.stdout.on('data', (d) => {
    buf += d
    for (let i; (i = buf.indexOf('\n')) >= 0; buf = buf.slice(i + 1)) { const m = JSON.parse(buf.slice(0, i)); waiting.get(m.id)?.(m); waiting.delete(m.id) }
  })
  const rpc = (method, params) => new Promise((ok) => { const id = ++n; waiting.set(id, ok); proc.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`) })
  const call = async (name, args) => {
    const r = (await rpc('tools/call', { name, arguments: args })).result
    if (r.isError) throw new Error(`${name}: ${r.content[0].text}`)
    return r
  }
  return { rpc, call }
}

// ---- ffmpeg reads JPEG frames on stdin ------------------------------------------------------
const ff = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(FPS), '-c:v', 'mjpeg', '-i', '-',
  '-c:v', 'libx264', '-preset', 'slow', '-crf', '23', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', out], { stdio: ['pipe', 'inherit', 'inherit'] })
const ffDone = new Promise((r) => ff.on('close', r))

// ---- the page, on a clock that only moves when we say -------------------------------------
const browser = await chromium.launch()
const ctx = await browser.newContext({ viewport: { width: W, height: H }, locale: 'en-US', acceptDownloads: false })
await ctx.addInitScript(() => {
  let now = 0, id = 0, queue = new Map()
  performance.now = () => now
  window.requestAnimationFrame = (cb) => { queue.set(++id, cb); return id }
  window.cancelAnimationFrame = (i) => { queue.delete(i) }
  window.__step = (ms) => {
    now += ms
    const q = queue
    queue = new Map()
    for (const cb of q.values()) { try { cb(now) } catch (e) { console.error(e) } }
  }
})
// overlay: cursor, click ring, caption, end card, the agent's calls (over the side panel). Not
// part of the app: drawn over it.
const logo = readFileSync(join(root, 'docs/brand/logo-on-dark.svg'), 'utf8').replace(/width="\d+" height="\d+"/, 'height="72"')
await ctx.addInitScript((logoSvg) => addEventListener('DOMContentLoaded', () => {
  const el = (html) => { const d = document.createElement('div'); d.innerHTML = html; const n = d.firstElementChild; document.body.appendChild(n); return n }
  el(`<div id="rec-ring" style="position:fixed;z-index:99998;left:0;top:0;width:34px;height:34px;margin:-17px 0 0 -17px;border-radius:50%;border:2px solid #F5B942;opacity:0;pointer-events:none"></div>`)
  el(`<svg id="rec-cursor" width="24" height="24" viewBox="0 0 24 24" style="position:fixed;z-index:99999;left:0;top:0;pointer-events:none;filter:drop-shadow(0 2px 3px rgba(0,0,0,.45))"><path d="M3 2l7.5 19 2.6-7.4L20.5 11z" fill="#fff" stroke="#0F1115" stroke-width="1.6" stroke-linejoin="round"/></svg>`)
  el(`<div id="rec-caption" style="position:fixed;z-index:99997;left:50%;bottom:92px;transform:translateX(-50%);opacity:0;pointer-events:none;white-space:nowrap;
    padding:10px 20px;border-radius:14px;background:rgba(15,17,21,.9);border:1px solid #2A2F3A;box-shadow:0 12px 40px rgba(0,0,0,.45);
    font-family:'Bricolage Grotesque Variable',sans-serif;font-weight:800;letter-spacing:-.02em;font-size:27px;color:#E8EAF0"></div>`)
  el(`<div id="rec-card" style="position:fixed;inset:0;z-index:99996;opacity:0;pointer-events:none;background:#0F1115;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:26px;
    background-image:linear-gradient(#1b1f27 1px,transparent 1px),linear-gradient(90deg,#1b1f27 1px,transparent 1px);background-size:32px 32px;font-family:'Inter Variable',sans-serif">
    ${logoSvg}
    <div style="font-family:'Bricolage Grotesque Variable',sans-serif;font-weight:800;letter-spacing:-.02em;font-size:54px;color:#E8EAF0;text-align:center;line-height:1.08">
      Draw your home. Furnish it.<br><span style="color:#F5B942">Walk through it.</span></div>
    <div style="font-size:20px;color:#9AA3B2;letter-spacing:.06em">OPEN SOURCE · NO ACCOUNT · NO CLOUD</div>
    <div style="font-size:20px;color:#4FB3FF">github.com/guilyx/crib</div></div>`)
  el(`<div id="rec-agent" style="position:fixed;z-index:99995;left:8px;top:54px;width:326px;opacity:0;pointer-events:none;padding:14px 16px;border-radius:14px;
    background:#0F1115;border:1px solid #2A2F3A;box-shadow:0 12px 40px rgba(0,0,0,.45);font-family:'Inter Variable',sans-serif;color:#E8EAF0">
    <div style="display:flex;align-items:center;gap:8px;font-weight:700;font-size:15px;margin-bottom:8px"><span style="width:9px;height:9px;border-radius:50%;background:#4ADE80"></span>Agent · MCP
      <span style="margin-left:auto;font-weight:500;font-size:12px;color:#9AA3B2">tool calls</span></div>
    <div id="rec-agent-log" style="display:flex;flex-direction:column;gap:7px;font-size:13px;line-height:1.35"></div></div>`)
  window.__recAgent = (tool, args, said) => {
    const log = document.getElementById('rec-agent-log'), d = document.createElement('div')
    d.innerHTML = `<div><span style="font-family:ui-monospace,monospace;color:#4FB3FF">${tool}</span> <span style="color:#C9CED8">${args}</span></div>`
      + (said ? `<div style="color:#9AA3B2;font-size:12px">→ ${said}</div>` : '')
    log.appendChild(d)
    while (log.children.length > 9) log.firstElementChild.remove()
  }
}), logo)
// Room geometry, asked of the 3D scene itself: where a floor is on screen, and a point on it that
// the cursor would really land on (not a wall, a window or a label in front of it).
await ctx.addInitScript(() => {
  const R = () => window.__cribR3F
  window.__recFloors = () => {
    const out = []
    R().scene.traverse((o) => { if (o.isMesh && o.name.startsWith('floor:')) out.push(o) })
    return out.map((f) => {
      if (!f.geometry.boundingBox) f.geometry.computeBoundingBox()
      const b = f.geometry.boundingBox.clone().applyMatrix4(f.matrixWorld)
      const pos = f.geometry.attributes.position, idx = f.geometry.index
      let area = 0 // the real area: an L-shaped room has a big bounding box
      for (let i = 0; i < (idx ? idx.count : pos.count); i += 3) {
        const [a, e, g] = [0, 1, 2].map((k) => (idx ? idx.getX(i + k) : i + k))
        area += Math.abs((pos.getX(e) - pos.getX(a)) * (pos.getZ(g) - pos.getZ(a)) - (pos.getX(g) - pos.getX(a)) * (pos.getZ(e) - pos.getZ(a))) / 2
      }
      return { f, b, area }
    }).sort((p, q) => q.area - p.area)
  }
  const screen = (x, y, z) => {
    const { camera, gl } = R(), r = gl.domElement.getBoundingClientRect()
    const p = new camera.position.constructor(x, y, z).project(camera)
    return { ndc: p, x: r.left + ((p.x + 1) / 2) * r.width, y: r.top + ((1 - p.y) / 2) * r.height }
  }
  /** The n-th biggest floor: its bounds in metres and its extent on screen. */
  window.__recRoom = (n) => {
    const fl = window.__recFloors()[n]
    if (!fl) return null
    const b = fl.b, pts = [[b.min.x, b.min.z], [b.max.x, b.min.z], [b.min.x, b.max.z], [b.max.x, b.max.z]].map(([x, z]) => screen(x, b.max.y, z))
    const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y)
    return {
      minX: b.min.x, maxX: b.max.x, minZ: b.min.z, maxZ: b.max.z, y: b.max.y,
      x: (Math.min(...xs) + Math.max(...xs)) / 2, y2: (Math.min(...ys) + Math.max(...ys)) / 2,
      size: Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)),
    }
  }
  /** Screen point at (u, v) across the n-th biggest floor, nudged until that floor is what the
   *  cursor hits there; null if it is hidden. */
  window.__recPoint = (n, u, v, spread = 0.05) => {
    const { camera, raycaster, scene } = R()
    const fl = window.__recFloors()[n]
    if (!fl) return null
    const { f, b } = fl
    for (const [du, dv] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1], [2, 0], [-2, 0], [0, 2], [0, -2]]) {
      const x = b.min.x + (u + du * spread) * (b.max.x - b.min.x), z = b.min.z + (v + dv * spread) * (b.max.z - b.min.z)
      const s = screen(x, b.max.y, z)
      raycaster.setFromCamera({ x: s.ndc.x, y: s.ndc.y }, camera)
      const hit = raycaster.intersectObjects(scene.children, true).find((h) => h.object.visible)
      const over = document.elementFromPoint(s.x, s.y)
      const covered = !over || over.tagName !== 'CANVAS'
      if (hit?.object === f && !covered && s.x > 360 && s.x < 1400 && s.y > 70 && s.y < 640) return { x: s.x, y: s.y, wx: x, wz: z, cam: camera.position.distanceTo(hit.point) }
    }
    return null
  }
})
const page = await ctx.newPage()
page.on('pageerror', (e) => console.error('page error:', String(e)))
// a fixed, example network address for the phone QR code (never the recording machine's)
await page.route('**/api/network', (r) => r.fulfill({ contentType: 'application/json', body: '{"addresses":["192.168.1.20"]}' }))
const cdp = await ctx.newCDPSession(page)
await page.goto(URL)
await page.waitForTimeout(1500)


// ---- director -------------------------------------------------------------------------------
const DT = 1000 / FPS
const sec = (s) => Math.max(1, Math.round(s * FPS))
const cur = { x: W * 0.78, y: H * 0.92 }
let ring = 0 // frames left of the click ring
let cap = { text: '', alpha: 0, target: 0 }
let card = { alpha: 0, target: 0 }
let agentPanel = { alpha: 0, target: 0 }
let frames = 0

const t0 = Date.now()
const log = (what) => console.log(`${((Date.now() - t0) / 1000).toFixed(0).padStart(5)} s  frame ${frames}  ${what}`)
async function grab() {
  const { data } = await cdp.send('Page.captureScreenshot', { format: 'jpeg', quality: 90 })
  const buf = Buffer.from(data, 'base64')
  if (!ff.stdin.write(buf)) await new Promise((r) => ff.stdin.once('drain', r))
  frames++
}
/** Advances the page one video frame and records it. */
async function tick(n = 1) {
  for (let i = 0; i < n; i++) {
    cap.alpha += Math.sign(cap.target - cap.alpha) * Math.min(Math.abs(cap.target - cap.alpha), 0.25 * 15 / FPS)
    card.alpha += Math.sign(card.target - card.alpha) * Math.min(Math.abs(card.target - card.alpha), 0.12 * 15 / FPS)
    agentPanel.alpha += Math.sign(agentPanel.target - agentPanel.alpha) * Math.min(Math.abs(agentPanel.target - agentPanel.alpha), 0.2 * 15 / FPS)
    const r = ring > 0 ? 1 - ring / sec(0.45) : 0
    await page.evaluate(({ dt, x, y, cap, card, agent, r, ringOn }) => {
      window.__step(dt)
      document.getElementById('rec-cursor').style.transform = `translate(${x - 3}px, ${y - 2}px)`
      const g = document.getElementById('rec-ring')
      g.style.opacity = ringOn ? String(1 - r) : '0'
      g.style.transform = `translate(${x}px, ${y}px) scale(${0.4 + r * 1.2})`
      const c = document.getElementById('rec-caption')
      if (c.dataset.text !== cap.text) { c.innerHTML = cap.text; c.dataset.text = cap.text }
      c.style.opacity = String(cap.alpha)
      c.style.transform = `translateX(-50%) translateY(${(1 - cap.alpha) * 10}px)`
      document.getElementById('rec-card').style.opacity = String(card.alpha)
      document.getElementById('rec-agent').style.opacity = String(agent)
    }, { dt: DT, x: cur.x, y: cur.y, cap, card, agent: agentPanel.alpha, r, ringOn: ring > 0 })
    if (ring > 0) ring--
    await grab()
  }
}
const hold = (s) => tick(sec(s))
/** Lets the page run (and the server answer) without recording, until `fn` is true in the page. */
async function until(fn, arg, max = 400) {
  for (let i = 0; i < max; i++) {
    if (await page.evaluate(fn, arg)) return
    await page.evaluate((dt) => window.__step(dt), DT)
    await page.waitForTimeout(40)
  }
  throw new Error(`timed out waiting for ${fn}`)
}
async function moveTo(x, y, s = 0.8) {
  const n = sec(s), x0 = cur.x, y0 = cur.y
  for (let i = 1; i <= n; i++) {
    const t = i / n, e = t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2
    cur.x = x0 + (x - x0) * e; cur.y = y0 + (y - y0) * e
    await page.mouse.move(cur.x, cur.y)
    await tick()
  }
}
/** Moves there and clicks. `settle`, if given, runs unrecorded until it is true in the page, so a
 *  view that takes a moment to load never shows as a blank frame. */
async function click(x, y, s = 0.8, settle) {
  await moveTo(x, y, s)
  await page.mouse.click(x, y)
  ring = sec(0.45)
  if (settle) await until(settle)
  await tick()
}
async function center(locator) {
  const b = await locator.boundingBox()
  if (!b) throw new Error(`not on screen: ${locator}`)
  return [b.x + b.width / 2, b.y + b.height / 2]
}
const clickOn = async (locator, s, settle) => { const [x, y] = await center(locator); await click(x, y, s, settle) }
let step = 0
function caption(text) {
  cap.text = text ? `<span style="color:#F5B942;margin-right:12px">${++step}</span>${text}` : cap.text
  cap.target = text ? 1 : 0
}
async function typeText(text) {
  for (const ch of text) { await page.keyboard.type(ch); await tick(2) }
}
/** Drags from (x, y) by (dx, dy) over `s` seconds, recorded. */
async function drag(x, y, dx, dy, s, button = 'left') {
  await moveTo(x, y, 0.5)
  await page.mouse.down({ button })
  const n = sec(s)
  for (let i = 1; i <= n; i++) {
    const t = i / n, e = t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2
    cur.x = x + dx * e; cur.y = y + dy * e
    await page.mouse.move(cur.x, cur.y)
    await tick()
  }
  await page.mouse.up({ button })
}
const roomPoint = async (n, u, v, spread = 0.05) => {
  for (const k of [1, 2, 3]) {
    const p = await page.evaluate(([n, u, v, s]) => window.__recPoint(n, u, v, s), [n, u, v, spread * k])
    if (p) return p
  }
  return null
}
const roomInfo = (n) => page.evaluate((n) => window.__recRoom(n), n)
/** A point of the canvas near (x, y) with nothing over it, for the wheel. */
const bare = (x, y) => page.evaluate(([x, y]) => {
  for (let r = 0; r < 200; r += 12) for (let a = 0; a < 6.3; a += 0.8) {
    const px = x + Math.cos(a) * r, py = y + Math.sin(a) * r
    if (document.elementFromPoint(px, py)?.tagName === 'CANVAS') return [px, py]
  }
  return [x, y]
}, [x, y])

// ---- the film ---------------------------------------------------------------------------------
// 1. the welcome screen, then "Start from a plan"
await hold(1.4)
await clickOn(page.getByText('Start from a plan'), 1.0)
await until(() => !!document.querySelector('svg') && document.body.innerText.includes('Import a plan image'))
await hold(0.6)

// 2. import the drawing
caption('Import the plan you already have')
const importBtn = page.getByText('Import a plan image', { exact: true })
const [chooser] = await Promise.all([page.waitForEvent('filechooser'), (async () => { await clickOn(importBtn, 0.9) })()])
await chooser.setFiles(join(here, 'demo-plan.png'))
await until(() => { const i = document.querySelector('svg image'); return !!i && i.getBoundingClientRect().width > 100 })
await hold(1.6)

// 3. set its scale: two clicks on a wall whose length is known, then type it
caption('Set the scale from one length you know')
await clickOn(page.getByRole('button', { name: 'Set the scale' }), 0.8)
const px = (x, y) => page.evaluate(([x, y]) => {
  const img = document.querySelector('svg image'), r = img.getBoundingClientRect()
  const w = img.width.baseVal.value || 1, h = img.height.baseVal.value || 1
  return [r.x + (x / 890) * r.width, r.y + (y / 842) * r.height, w, h]
}, [x, y])
const [ax, ay] = await px(60, 240)
await click(ax, ay, 1.0)
const [bx, by] = await px(60, 780)
await click(bx, by, 1.0)
await tick(sec(0.3))
await clickOn(page.locator('input[placeholder="m"]'), 0.7)
await typeText('9')
await page.keyboard.press('Enter')
await until(() => !document.body.innerText.includes('Real distance'))
await hold(1.0)

// 4. generate the floor from the drawing
caption('Generate the walls, rooms and doors')
await clickOn(page.getByRole('button', { name: /Generate the plan/ }), 0.9)
await tick(sec(0.4))
await until(() => !document.body.innerText.includes('reading the plan'))
await hold(2.4)

// 5. the same building in 3D, and a look around
log('3d')
await clickOn(page.getByRole('button', { name: /^Design/ }).first(), 0.8,
  () => !!document.querySelector('canvas') && document.querySelectorAll('[data-room-label]').length > 3)
caption('That’s your home, in 3D')
await tick(sec(0.6))
await drag(1320, 110, -300, 20, 1.6) // grab the sky: a drag that starts on a wall would select it
await hold(0.6)

// 6. one click for a style
log('styles')
caption('One click styles the whole floor')
await clickOn(page.getByRole('button', { name: 'Rooms', exact: true }), 0.6)
await clickOn(page.locator('button[title="Loft"]').first(), 0.8)
await hold(1.1)
await clickOn(page.locator('button[title="Warm"]').first(), 0.6)
await hold(1.3)

// 7. furnish the living room: bring it to the middle (a right-drag pans), come closer, then a
// sofa against the far wall, a coffee table and an armchair
log('furnish')
caption('Furnish it')
{
  const grip = await roomPoint(0, 0.5, 0.5, 0.12)
  await drag(grip.x, grip.y, 720 - grip.x, 405 - grip.y, 1.0, 'right')
  const [wx, wy] = await bare(720, 405)
  await moveTo(wx, wy, 0.3)
  for (let i = 0; i < 30 && (await roomInfo(0)).size < 580; i++) { await page.mouse.wheel(0, -120); await tick() }
  await tick(sec(0.3))
}
// a long wall, the one the camera sees best (the farther one)
const living = await roomInfo(0)
const sides = living.maxX - living.minX >= living.maxZ - living.minZ
  ? [[0.5, 0.1, 0, 1], [0.5, 0.9, 0, -1]] // u, v, and the way into the room
  : [[0.1, 0.5, 1, 0], [0.9, 0.5, -1, 0]]
let wall = null
for (const [u, v, nx, nz] of sides) {
  const p = await roomPoint(0, u, v)
  if (p && (!wall || p.cam > wall.p.cam)) wall = { u, v, nx, nz, p }
}
const furnitureTab = page.getByRole('button', { name: 'Furniture', exact: true })
/** Opens a category, picks an item, and drops it at (u, v) across the living room. */
async function place(category, item, u, v) {
  await clickOn(furnitureTab, 0.6)
  await clickOn(page.getByRole('button', { name: category, exact: true }), 0.6)
  await clickOn(page.getByRole('button', { name: item }).first(), 0.6)
  const s = await roomPoint(0, u, v)
  await click(s.x, s.y, 0.9)
  await hold(0.6)
}
{
  const { u, v, nx, nz } = wall
  // metres from the middle of that wall: into the room, and along it
  const at = (into, along) => [u + (nx * into + nz * along) / (living.maxX - living.minX), v + (nz * into + nx * along) / (living.maxZ - living.minZ)]
  await place('Lounge', /3-seat sofa/, ...at(0, -1.6))
  await place('Lounge', /Coffee table/, ...at(1.3, -1.6))
  await place('Lounge', /Armchair/, ...at(1.5, 0.1))
  await place('Dining', /Table for 6/, ...at(1.7, 2.4))
}
await page.keyboard.press('Escape') // done placing: nothing selected
await moveTo(1380, 160, 0.4)
await hold(0.8)

// 8. a path-traced render of that view: the samples sped up, then the finished picture
log('render')
caption('Render it, photoreal')
const target = preview ? 8 : 150
await page.evaluate((n) => window.__cribStore.setState({ renderSamples: n }), target)
await clickOn(page.getByRole('button', { name: /^Render/ }).first(), 0.8, () => (window.__cribPT?.samples ?? 0) >= 1)
const samples = () => page.evaluate(() => window.__cribPT?.samples ?? 0)
for (let i = 0; (await samples()) < target; i++) {
  for (let k = 1; k < Math.min(10, 1 + i); k++) await page.evaluate((dt) => window.__step(dt), DT)
  await tick()
  if (i % 5 === 0) log(`render: ${(await samples()).toFixed(0)} samples`)
}
await hold(2.0)
await clickOn(page.getByRole('button', { name: /^Render/ }).first(), 0.6) // back to the live view

// 9. or just ask: the command bar furnishes the other rooms; then a step back to see them all
log('assistant')
caption('Or just ask')
await moveTo(900, 300, 0.4)
await page.keyboard.press('/')
await until(() => !!document.querySelector('[role="dialog"] input'))
await tick(sec(0.3))
await typeText('furnish the other rooms')
await tick(sec(0.3))
{
  const before = await page.evaluate(() => window.__cribStore.getState().design.items.length)
  await page.keyboard.press('Enter')
  await until((n) => window.__cribStore.getState().design.items.length > n, before)
}
await hold(1.0)
await page.keyboard.press('Escape')
{
  const [wx, wy] = await bare(880, 405)
  await moveTo(wx, wy, 0.4)
  for (let i = 0; i < 30 && (await roomInfo(0)).size > 330; i++) { await page.mouse.wheel(0, 120); await tick() }
}
await hold(1.8)

// 9. the plan draws it as furniture, not boxes
log('plan')
caption('The plan draws real furniture')
await clickOn(page.getByRole('button', { name: /^Plan/ }).first(), 0.8)
{ // zoom in on the sofa
  const at = await page.evaluate(() => {
    const it = window.__cribStore.getState().design.items[0]
    const svg = [...document.querySelectorAll('svg')].sort((a, b) => b.getBoundingClientRect().width - a.getBoundingClientRect().width)[0]
    const m = svg?.getScreenCTM()
    if (!it || !m) return null
    const p = new DOMPoint(it.position[0], it.position[2]).matrixTransform(m)
    return [p.x, p.y]
  })
  const [zx, zy] = at && at[0] > 360 && at[0] < 1400 && at[1] > 60 && at[1] < 700 ? at : [880, 400]
  await moveTo(zx, zy, 0.6)
  for (let i = 0; i < 4; i++) { await page.mouse.wheel(0, -100); await tick(2) }
}
await hold(1.8)

// 10. walk through it
log('tour')
caption('Walk through it')
await page.evaluate(({ nx, nz, depth }) => {
  const st = window.__cribStore.getState()
  const sofa = st.design.items[0], level = st.plan.levels.find((l) => l.id === sofa.level)
  const back = Math.min(3.2, depth - 1.2)
  window.__cribStore.setState({ spawn: { level: sofa.level, position: [sofa.position[0] + nx * back, level.elevation + 1.62, sofa.position[2] + nz * back], yaw: Math.atan2(nx, nz) } })
}, { nx: wall.nx, nz: wall.nz, depth: wall.nx ? living.maxX - living.minX : living.maxZ - living.minZ })
await page.evaluate(() => { window.__cribDebug = '' })
await clickOn(page.getByRole('button', { name: /^Tour/ }).first(), 0.8, () => !!window.__cribDebug) // walking: drawn at least once
await tick(sec(0.7))
const sideways = wall.nx === 0 ? 'KeyD' : 'KeyA' // slide along the room, towards the dining table
await page.keyboard.down(sideways)
await hold(1.4)
await page.keyboard.up(sideways)
await hold(0.6)

// 11. on a phone
log('phone')
caption('Open it on your phone')
await clickOn(page.locator('button[title="Open on a phone"]'), 0.9)
await hold(2.4)
await page.keyboard.press('Escape')

// 12. take it with you
log('export')
caption('Export it: PDF, CAD, BIM, 3D, AR, furniture list')
await clickOn(page.locator('button[title="Export"]'), 0.8)
await moveTo(...(await center(page.getByText('Furniture list (.csv)'))), 0.7)
await hold(1.8)

// 13. an agent builds a flat over MCP, a fixed list of calls here; the open tab shows each edit
// as it lands, no reload
log('agent')
{
  const agent = mcpClient()
  await agent.rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'demo', version: '1' } })
  const project = (await agent.call('create_project', { name: 'Flat by an agent' })).structuredContent.project
  caption('')
  await hold(0.3)
  await page.goto(`${URL}/?house=${project}&mode=plan`)
  await until(() => /\d+ rooms/i.test(document.body.innerText) && !!document.getElementById('rec-agent'))
  caption('Or let an AI agent build it, over MCP')
  agentPanel.target = 1
  await hold(0.8)
  const short = (text) => { const s = text.replace(/\b(?:r|o|w|lvl)_[a-z0-9]+,? ?/g, '').replace(/ \(\)/, ''); return s.length > 74 ? `${s.slice(0, 72)}…` : s }
  const say = (tool, args, said) => page.evaluate(([a, b, c]) => window.__recAgent(a, b, c), [tool, args, said])
  const calls = [
    ['add_room', 'Living room, 5.5 × 4.2 m', { name: 'Living room', x: 0, y: 0, width: 5.5, depth: 4.2 }],
    ['add_room', 'Kitchen, east of it', { name: 'Kitchen', x: 5.5, y: 0, width: 3.2, depth: 4.2 }],
    ['add_room', 'Bedroom', { name: 'Bedroom', x: 0, y: 4.2, width: 4, depth: 3.6 }],
    ['add_room', 'Bathroom', { name: 'Bathroom', x: 4, y: 4.2, width: 2.4, depth: 2.2 }],
    ['add_room', 'Hall', { name: 'Hall', x: 6.4, y: 4.2, width: 2.3, depth: 3.6 }],
    ['add_opening', 'door, living room → kitchen', { room: 'Living room', side: 'east' }],
    ['add_opening', 'door, living room → bedroom', { room: 'Living room', side: 'south', position: 0.3 }],
    ['add_opening', 'door, bathroom → hall', { room: 'Bathroom', side: 'east' }],
    ['add_opening', 'front door', { room: 'Hall', side: 'south', width: 0.93 }],
    ['add_opening', 'windows', { room: 'Living room', side: 'north', type: 'window', position: 0.3 }],
    ['add_opening', '', { room: 'Living room', side: 'north', type: 'french', position: 0.75 }],
    ['add_opening', '', { room: 'Kitchen', side: 'north', type: 'window' }],
    ['add_opening', '', { room: 'Bedroom', side: 'west', type: 'window' }],
    ['furnish', 'every room', {}],
    ['apply_style', 'warm', { style: 'warm' }],
  ]
  for (const [tool, label, args] of calls) {
    const r = await agent.call(tool, { project, ...args })
    if (label) await say(tool, label, short(r.content[0].text))
    await hold(label ? 0.55 : 0.15)
  }
  const check = (await agent.call('get_project', { project })).structuredContent
  await say('get_project', 'check the work', `${check.rooms.length} rooms, ${check.furniture.length} pieces, ${check.problems.length ? `${check.problems.length} problems` : 'no problems'}`)
  await hold(1.6)
  agentPanel.target = 0
  await clickOn(page.getByRole('button', { name: /^Design/ }).first(), 0.8,
    () => !!document.querySelector('canvas') && document.querySelectorAll('[data-room-label]').length > 3)
  await tick(sec(0.6))
  await drag(1320, 110, -260, 10, 1.6)
  await hold(1.4)
}

// end card
caption('')
card.target = 1
await hold(3.4)

ff.stdin.end()
await ffDone
await browser.close()
console.log(`wrote ${out}: ${frames} frames, ${(frames / FPS).toFixed(1)} s`)
process.exit(0)
