// Headless performance benchmark for the CRIB web app.
//
//   pnpm api &                       # serves the built app on :8787
//   node apps/web/scripts/bench.mjs  # [url] defaults to http://localhost:8787
//   (needs Playwright: a local install, or NODE_PATH pointing at a global one)
//
// Measures what a user feels: load time, GPU draw calls per frame, and how many React components
// re-render for one edit, during a furniture drag, a wall drag and path-tracer progress updates.
// Renders are counted from the React DevTools hook (no app changes, works on the production build).
import { createRequire } from 'node:module'

// plain require so NODE_PATH works with a globally installed Playwright
const { chromium } = createRequire(import.meta.url)('playwright')

const url = process.argv[2] ?? 'http://localhost:8787'

/** Installed before any app script: counts component fibers that actually rendered per commit. */
function devtoolsHook() {
  const seen = new WeakMap()
  // 14 (MemoComponent) is the memo() wrapper, visited even when its child bails out: not a render
  const COMPONENT_TAGS = new Set([0, 1, 11, 15])
  const stats = { renders: 0, commits: 0 }
  window.__benchStats = stats
  const visit = (fiber) => {
    // iterative DFS: React trees here are deep enough to blow the stack recursively
    const stack = [fiber]
    while (stack.length) {
      const f = stack.pop()
      if (!f) continue
      if (COMPONENT_TAGS.has(f.tag)) {
        const rec = seen.get(f) ?? (f.alternate && seen.get(f.alternate))
        if (!rec || rec.props !== f.memoizedProps || rec.state !== f.memoizedState) {
          stats.renders++
          const next = { props: f.memoizedProps, state: f.memoizedState }
          seen.set(f, next)
          if (f.alternate) seen.set(f.alternate, next)
        }
      }
      if (f.sibling) stack.push(f.sibling)
      if (f.child) stack.push(f.child)
    }
  }
  let id = 0
  window.__REACT_DEVTOOLS_GLOBAL_HOOK__ = {
    supportsFiber: true,
    renderers: new Map(),
    inject(r) { this.renderers.set(++id, r); return id },
    onCommitFiberRoot(_id, root) { stats.commits++; visit(root.current) },
    onCommitFiberUnmount() {},
    onPostCommitFiberRoot() {},
    checkDCE() {},
  }
}

const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] })
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } })
await page.addInitScript(devtoolsHook)
const errors = []
page.on('pageerror', (e) => errors.push(e.message))

const transferred = { js: 0, total: 0 }
page.on('response', async (r) => {
  try {
    const len = Number(r.headers()['content-length'] ?? (await r.body()).length)
    transferred.total += len
    if (r.url().endsWith('.js')) transferred.js += len
  } catch { /* ignore */ }
})

// never write to the project being measured: answer saves locally
await page.route(/\/api\/houses\/[^/]+\/(design|plan)$/, (route) =>
  route.request().method() === 'PUT'
    ? route.fulfill({ json: { ok: true, savedAt: Date.now() / 1000 } })
    : route.continue())

const t0 = Date.now()
await page.goto(`${url}/?house=lrsy&mode=design`)
await page.waitForFunction(() => window.__cribStore?.getState().plan && window.__cribR3F?.gl, null, { timeout: 120_000 })
const loadMs = Date.now() - t0

// let the scene settle (textures, IBL, composer)
await page.waitForTimeout(4000)

const frame = await page.evaluate(async () => {
  const gl = window.__cribR3F.gl
  const raf = () => new Promise((r) => requestAnimationFrame(r))
  gl.info.autoReset = false
  gl.info.reset()
  const N = 10
  const t = performance.now()
  for (let i = 0; i < N; i++) await raf()
  const ms = (performance.now() - t) / N
  const calls = gl.info.render.calls / N, tris = gl.info.render.triangles / N
  gl.info.autoReset = true
  let meshes = 0
  const mats = new Set()
  window.__cribR3F.scene.traverse((o) => { if (o.isMesh) { meshes++; mats.add(o.material) } })
  return { calls: Math.round(calls), triangles: Math.round(tris), meshes, materials: mats.size, geometries: gl.info.memory.geometries, frameMs: +ms.toFixed(1) }
})

/** Run `fn(i)` n times, one per animation frame, and report React renders and main-thread time. */
async function scenario(name, n, body) {
  return page.evaluate(async ({ n, body }) => {
    const fn = new Function('s', 'i', body)
    const store = window.__cribStore
    const raf = () => new Promise((r) => requestAnimationFrame(r))
    await raf()
    const stats = window.__benchStats
    const r0 = stats.renders, c0 = stats.commits, h0 = store.getState().history.length
    let js = 0
    for (let i = 0; i < n; i++) {
      const t = performance.now()
      fn(store.getState(), i)
      await Promise.resolve()
      js += performance.now() - t
      await raf()
    }
    return { renders: stats.renders - r0, commits: stats.commits - c0, undoSteps: store.getState().history.length - h0, jsMs: +js.toFixed(1) }
  }, { n, body }).then((r) => ({ name, n, ...r }))
}

const results = []
results.push(await scenario('select item', 1, `s.select(s.design.items[0].id)`))
results.push(await scenario('drag furniture (60 moves)', 60,
  `const it = s.design.items[0]; s.updateItem(it.id, { position: [it.position[0] + 0.01, it.position[1], it.position[2]] }); if (i === 59) s.endGesture?.()`))
results.push(await scenario('drag wall in plan (60 moves)', 60,
  `const l = s.plan.levels.find((x) => x.id === s.levelId); const w = l.walls[0]; s.moveWall(w.id, [w.from[0] + 0.005, w.from[1]], [w.to[0] + 0.005, w.to[1]]); if (i === 59) s.endGesture?.()`))
results.push(await scenario('path-trace progress (100 ticks)', 100, `s.set({ renderProgress: i / 100 })`))
results.push(await scenario('sun slider (30 steps)', 30, `s.set({ sun: 0.3 + i * 0.01 })`))

const heap = await page.evaluate(() => performance.memory?.usedJSHeapSize ?? 0)
await browser.close()

const out = {
  loadMs, transferredKB: { js: Math.round(transferred.js / 1024), total: Math.round(transferred.total / 1024) },
  heapMB: +(heap / 1048576).toFixed(1), frame, scenarios: results, errors,
}
console.log(JSON.stringify(out, null, 2))
