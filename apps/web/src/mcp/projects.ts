// Where an agent's edits go: the crib server's projects, the same files the app saves. Each edit is
// also sent, as immer patches, to everyone who has the project open (backend/crib/api/live.py), so
// a person watching sees the agent build. A memory store stands in for the server in tests.
import { applyPatches, enablePatches, produceWithPatches, type Draft, type Patch } from 'immer'
import { blankPlan } from '../lib/blank'
import { syncModels } from '../lib/catalog'
import { t } from '../lib/i18n'
import type { Ask } from '../lib/live'
import type { Design, HousePlan, Level } from '../lib/types'

enablePatches()

export interface Docs { plan: HousePlan; design: Design }
/** Changes the drafts; `now` is the project as it stands, to read from (the drafts are for writing). */
export type Edit = (plan: Draft<HousePlan>, design: Draft<Design>, now: Docs) => void
/** What an open tab makes and sends back: a picture or a 3D file, base64. */
export interface Answer { mimeType: string; data: string }
export interface Question { what: Ask; level?: string; samples?: number }
/** What the server reads off a floor-plan image (POST /vectorize). */
export type Traced = Pick<Level, 'walls' | 'rooms' | 'openings'>
export interface Uploaded { file: string; id?: string; name?: string }

export interface Projects {
  list(): Promise<{ id: string; name: string; levels: number }[]>
  /** A new project, empty or a copy of another. */
  create(name: string, copyFrom?: string): Promise<string>
  /** A new project holding these documents (an exported .json). */
  import(name: string, docs: Docs): Promise<string>
  rename(id: string, name: string): Promise<void>
  remove(id: string): Promise<void>
  read(id: string): Promise<Docs>
  /** One edit, saved and shown to whoever has the project open; undoable. Edits to a project run
   *  one at a time, each on the result of the last: read what it needs from `now`, not beforehand. */
  change(id: string, edit: Edit): Promise<Docs>
  /** Takes back this connection's last edit. False when there is none, or when the project was
   *  edited by someone else since (their edit would be lost). */
  undo(id: string): Promise<boolean>
  /** Puts back what undo took back, on the same terms. */
  redo(id: string): Promise<boolean>
  /** Stores a file with the project: a reference drawing or a 3D model. */
  upload(id: string, kind: 'drawings' | 'models', name: string, bytes: Uint8Array): Promise<Uploaded>
  /** Reads walls, rooms and openings off a stored drawing. Writes nothing. */
  trace(id: string, drawing: string, metresPerPx: number): Promise<Traced>
  /** Asks a tab that has the project open for what only a browser makes. With `open`, opens one
   *  first when there is none. */
  ask(id: string, q: Question, ms: number, open?: boolean): Promise<Answer>
  /** Where a person opens the project. */
  url(id: string): string
}

interface Live {
  send: (m: object) => void; open: () => boolean; close: () => void
  /** tabs on the channel besides us */
  tabs: () => number
  ask: (q: Question, ms: number) => Promise<Answer>
}

/** What a store needs below the editing: the server's routes, and the live channel. */
export interface Backing {
  list: Projects['list']
  create: Projects['create']
  load(id: string): Promise<Docs>
  save(id: string, docs: Docs, which: { plan: boolean; design: boolean }): Promise<void>
  rename(id: string, name: string): Promise<void>
  remove(id: string): Promise<void>
  upload: Projects['upload']
  trace: Projects['trace']
  url: Projects['url']
  /** Opens a link in this machine's browser. */
  open?(url: string): void
  /** Connects to the project's live channel: calls `on` for others' edits, resolves with a sender,
   *  or null where there is none. */
  live?(id: string, on: (m: LiveIn) => void): Promise<Live | null>
}
type LiveIn = { type: 'patch'; target: 'plan' | 'design'; patches: Patch[] } | { type: 'state'; plan?: HousePlan; design?: Design }

/** No tab has the project open. */
export class NoTab extends Error {}

const EMPTY: Design = { version: 2, items: [], rooms: {}, scenes: {}, walls: {}, addedWalls: [], openings: {}, addedOpenings: [] }
export const fresh = (d: Partial<Design> = {}): Design => {
  const { savedAt: _, ...rest } = { ...EMPTY, ...d, walls: d.walls ?? {}, addedWalls: d.addedWalls ?? [], openings: d.openings ?? {}, addedOpenings: d.addedOpenings ?? [] }
  return rest
}

interface Step { before: Docs; after: Docs; undo: Patch[]; redo: Patch[] }
interface Session { docs: Docs; steps: Step[]; undone: Step[]; queue: Promise<unknown>; live: Live | null }

/** Same content, whatever the key order (a document read back from the server may have another). */
const same = (a: unknown, b: unknown): boolean => {
  if (a === b) return true
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return false
  const ka = Object.keys(a).filter((k) => (a as Record<string, unknown>)[k] !== undefined), kb = Object.keys(b).filter((k) => (b as Record<string, unknown>)[k] !== undefined)
  return ka.length === kb.length && ka.every((k) => same((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]))
}

const split = (patches: Patch[], target: 'plan' | 'design') =>
  patches.filter((p) => p.path[0] === target).map((p) => ({ ...p, path: p.path.slice(1) }))
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

export function projects(io: Backing): Projects {
  const sessions = new Map<string, Session>()

  /** One operation at a time per project, in the order asked, on the project as it is now: kept up
   *  to date by the live channel while that is open, read again from the server otherwise. */
  const run = <T>(id: string, fn: (s: Session) => Promise<T>): Promise<T> => {
    let s = sessions.get(id)
    if (!s) sessions.set(id, (s = { docs: undefined as unknown as Docs, steps: [], undone: [], queue: Promise.resolve(), live: null }))
    const go = async () => {
      if (!s.live?.open()) {
        try { s.docs = await io.load(id) } catch (e) { if (!s.steps.length) sessions.delete(id); throw e }
        s.live = (await io.live?.(id, (m) => {
          try {
            if (m.type === 'patch') s.docs = { ...s.docs, [m.target]: applyPatches(s.docs[m.target], m.patches) }
            if (m.type === 'state') s.docs = { plan: m.plan ?? s.docs.plan, design: m.design ? fresh(m.design) : s.docs.design }
          } catch { /* a patch for something already gone: the next read settles it */ }
        })) ?? null
      }
      // the project's own 3D models join the catalogue (added only: several projects share it)
      syncModels(s.docs.design.models, true)
      return fn(s)
    }
    const out = s.queue.then(go, go)
    s.queue = out.catch(() => {})
    return out
  }
  /** Saved first: an edit the server refused is shown to no one. */
  const publish = async (id: string, s: Session, docs: Docs, patches: Patch[]) => {
    await io.save(id, docs, { plan: patches.some((p) => p.path[0] === 'plan'), design: patches.some((p) => p.path[0] === 'design') })
    s.docs = docs
    for (const target of ['plan', 'design'] as const) {
      const p = split(patches, target)
      if (p.length) s.live?.send({ type: 'patch', target, patches: p })
    }
  }
  const change: Projects['change'] = (id, edit) => run(id, async (s) => {
    const before = s.docs
    const [after, patches, inverse] = produceWithPatches(before, (d) => { edit(d.plan, d.design, before) })
    if (!patches.length) return before
    await publish(id, s, after, patches)
    s.steps = [...s.steps.slice(-29), { before, after, undo: inverse, redo: patches }]
    s.undone = []
    return after
  })

  return {
    list: () => io.list(),
    create: (name, copyFrom) => io.create(name, copyFrom),
    import: async (name, docs) => {
      const id = await io.create(name)
      // the drawings' image files are not in a .json: keep the building, drop dangling references
      await io.save(id, { plan: { ...docs.plan, id, name, drawings: [] }, design: fresh(docs.design) }, { plan: true, design: true })
      return id
    },
    rename: async (id, name) => {
      await io.rename(id, name)
      await change(id, (plan) => { plan.name = name }) // what we hold, and open tabs, follow
    },
    remove: async (id) => {
      const s = sessions.get(id)
      if (s) { await s.queue; s.live?.close(); sessions.delete(id) }
      await io.remove(id)
    },
    read: (id) => run(id, async (s) => s.docs),
    change,
    undo: (id) => run(id, async (s) => {
      const last = s.steps.at(-1)
      if (!last || !same(last.after, s.docs)) return false
      await publish(id, s, last.before, last.undo)
      s.steps = s.steps.slice(0, -1)
      s.undone = [...s.undone, last]
      return true
    }),
    redo: (id) => run(id, async (s) => {
      const next = s.undone.at(-1)
      if (!next || !same(next.before, s.docs)) return false
      await publish(id, s, next.after, next.redo)
      s.undone = s.undone.slice(0, -1)
      s.steps = [...s.steps, next]
      return true
    }),
    upload: (id, kind, name, bytes) => io.upload(id, kind, name, bytes),
    trace: (id, drawing, metresPerPx) => io.trace(id, drawing, metresPerPx),
    url: (id) => io.url(id),
    ask: async (id, q, ms, open) => {
      let live = await run(id, async (s) => s.live)
      if (!live?.tabs() && open && io.open) {
        io.open(io.url(id))
        // the app loads, opens the project, then joins its channel
        for (let i = 0; i < 100 && !live?.tabs(); i++) { await wait(250); live = await run(id, async (s) => s.live) }
        if (live?.tabs()) await wait(1500)
      }
      if (!live?.tabs()) throw new NoTab(`no browser has this project open in crib: open ${io.url(id)}${io.open ? ', or ask again with open: true' : ''}`)
      return live.ask(q, ms)
    },
  }
}

// ---- the crib server ---------------------------------------------------------------------------
export function server(base: string, app = base): Backing {
  const call = async <T>(path: string, init?: RequestInit): Promise<T> => {
    let r: Response
    try {
      r = await fetch(base + path, { ...init, ...(typeof init?.body === 'string' && { headers: { 'content-type': 'application/json' } }), signal: AbortSignal.timeout(120_000) })
    } catch {
      throw new Error(`crib is not running at ${base}: start it (cd backend && uv run crib-api), or set CRIB_URL`)
    }
    if (!r.ok) {
      const why = await r.text()
      throw new Error(r.status === 404 && !why.includes('drawing') ? 'no such project: list_projects gives their ids' : `crib answered ${r.status}: ${why}`)
    }
    return r.json() as Promise<T>
  }
  const send = (path: string, method: string, body: unknown) => call(path, { method, body: JSON.stringify(body) })
  const at = (id: string) => `/api/houses/${encodeURIComponent(id)}`
  return {
    list: () => call('/api/houses'),
    create: async (name, copyFrom) => (await send('/api/houses', 'POST', { name, copyFrom, levelName: t('Rez-de-chaussée') }) as { id: string }).id,
    load: async (id) => {
      const [plan, design] = await Promise.all([call<HousePlan>(`${at(id)}/plan`), call<Design>(`${at(id)}/design`)])
      return { plan, design: fresh(design) }
    },
    save: async (id, docs, which) => {
      await Promise.all([which.plan && send(`${at(id)}/plan`, 'PUT', docs.plan), which.design && send(`${at(id)}/design`, 'PUT', docs.design)])
    },
    rename: async (id, name) => { await send(at(id), 'PATCH', { name }) },
    remove: async (id) => { await call(at(id), { method: 'DELETE' }) },
    upload: async (id, kind, name, bytes) => {
      const form = new FormData()
      form.append(kind === 'drawings' ? 'files' : 'file', new Blob([bytes as Uint8Array<ArrayBuffer>]), name)
      const r = await call<{ saved?: Uploaded[]; file?: string }>(`${at(id)}/${kind}`, { method: 'POST', body: form })
      const out = r.saved?.[0] ?? (r.file ? { file: r.file } : null)
      if (!out) throw new Error('crib did not keep the file: png, jpg, webp or gif for a plan, .glb for a model')
      return out
    },
    trace: (id, drawing, metresPerPx) => send(`${at(id)}/vectorize`, 'POST', { drawing, metresPerPx }) as Promise<Traced>,
    url: (id) => `${app}/?house=${encodeURIComponent(id)}`,
    open: (url) => {
      const [cmd, ...args] = process.platform === 'darwin' ? ['open', url] : process.platform === 'win32' ? ['cmd', '/c', 'start', '', url] : ['xdg-open', url]
      void import('node:child_process').then((cp) => cp.spawn(cmd, args, { detached: true, stdio: 'ignore' }).on('error', () => {}).unref())
    },
    live: async (id, on) => {
      if (typeof WebSocket === 'undefined') return null
      const ws = new WebSocket(`${base.replace(/^http/, 'ws')}${at(id)}/live`)
      const opened = await new Promise<boolean>((ok) => {
        ws.onopen = () => ok(true); ws.onerror = () => ok(false); setTimeout(() => ok(false), 2000)
      })
      if (!opened) { ws.close(); return null }
      // someone with the project open may have edits not saved yet: ask them for it, as a tab does
      let peers = 0, settle: () => void = () => {}
      const state = new Promise<void>((ok) => { settle = ok; setTimeout(ok, 1500) })
      const asked = new Map<string, { by?: string; parts: string[]; got: number; done: (a: Answer | Error) => void }>()
      ws.onmessage = (e) => {
        let m: { type?: string; count?: number; id?: string; by?: string; error?: string; mimeType?: string; data?: string; part?: number; parts?: number }
        try { m = JSON.parse(String(e.data)) } catch { return }
        if (m.type === 'peers') { peers = m.count ?? 0; if (peers <= 1) settle() }
        if (m.type === 'patch' || m.type === 'state') on(m as LiveIn)
        if (m.type === 'state') settle()
        const w = m.type === 'answer' ? asked.get(m.id ?? '') : undefined
        if (!w || (w.by ??= m.by) !== m.by) return // the first tab to answer is the one we listen to
        if (m.error) return w.done(new Error(`the crib tab could not: ${m.error}`))
        w.parts[m.part ?? 0] = m.data ?? ''
        if (++w.got >= (m.parts ?? 1)) w.done({ mimeType: m.mimeType ?? 'application/octet-stream', data: w.parts.join('') })
      }
      ws.onclose = () => { for (const w of asked.values()) w.done(new Error('the connection to crib closed')) }
      ws.send(JSON.stringify({ type: 'hello' }))
      await state
      return {
        send: (m) => { if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(m)) },
        open: () => ws.readyState === WebSocket.OPEN,
        close: () => ws.close(),
        tabs: () => Math.max(0, peers - 1),
        ask: (q, ms) => new Promise<Answer>((ok, fail) => {
          const id = Math.random().toString(36).slice(2, 12)
          const timer = setTimeout(() => done(new Error(`no crib tab answered within ${Math.round(ms / 1000)} s`)), ms)
          const done = (a: Answer | Error) => { clearTimeout(timer); asked.delete(id); if (a instanceof Error) fail(a); else ok(a) }
          asked.set(id, { parts: [], got: 0, done })
          ws.send(JSON.stringify({ type: 'ask', id, ...q }))
        }),
      }
    },
  }
}

// ---- in memory, for tests ------------------------------------------------------------------------
/** `tab` plays a browser with the project open; `trace` plays the server reading a drawing. */
export function memory(seed: Record<string, Docs> = {}, opts: { tab?: (q: Question) => Answer; trace?: (metresPerPx: number) => Traced } = {}): Backing & { docs: Record<string, Docs>; files: Record<string, Uint8Array> } {
  const docs = { ...seed }, files: Record<string, Uint8Array> = {}
  const slug = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'project'
  const known = (id: string) => { if (!docs[id]) throw new Error('no such project: list_projects gives their ids'); return docs[id] }
  return {
    docs, files,
    list: async () => Object.entries(docs).map(([id, d]) => ({ id, name: d.plan.name, levels: d.plan.levels.length })),
    create: async (name, copyFrom) => {
      let id = slug(name)
      for (let n = 2; docs[id]; n++) id = `${slug(name)}-${n}`
      docs[id] = copyFrom ? structuredClone({ ...known(copyFrom), plan: { ...known(copyFrom).plan, id, name } }) : { plan: blankPlan(id, name, t('Rez-de-chaussée')), design: fresh() }
      return id
    },
    load: async (id) => known(id),
    save: async (id, d) => { docs[id] = d },
    rename: async (id, name) => { docs[id] = { ...known(id), plan: { ...known(id).plan, name } } },
    remove: async (id) => { known(id); delete docs[id] },
    upload: async (id, kind, name, bytes) => {
      const file = `${kind === 'drawings' ? 'plans' : 'models'}/${name}`
      files[`${id}/${file}`] = bytes
      if (kind === 'models') return { file }
      const entry = { id: `d${Object.keys(files).length}`, name: name.replace(/\.\w+$/, ''), file }
      docs[id] = { ...known(id), plan: { ...known(id).plan, drawings: [...known(id).plan.drawings, entry] } }
      return entry
    },
    trace: async (id, _drawing, mpp) => { known(id); if (!opts.trace) throw new Error('crib is not running'); return opts.trace(mpp) },
    url: (id) => `http://localhost:8787/?house=${id}`,
    ...(opts.tab && { live: async () => ({ send: () => {}, open: () => true, close: () => {}, tabs: () => 1, ask: async (q: Question) => opts.tab!(q) }) }),
  }
}
