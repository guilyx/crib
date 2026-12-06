// Where an agent's edits go: the crib server's projects, the same files the app saves. Each edit is
// also sent, as immer patches, to everyone who has the project open (backend/crib/api/live.py), so
// a person watching sees the agent build. A memory store stands in for the server in tests.
import { applyPatches, enablePatches, produceWithPatches, type Draft, type Patch } from 'immer'
import { blankPlan } from '../lib/blank'
import { t } from '../lib/i18n'
import type { Design, HousePlan } from '../lib/types'

enablePatches()

export interface Docs { plan: HousePlan; design: Design }
/** Changes the drafts; `now` is the project as it stands, to read from (the drafts are for writing). */
export type Edit = (plan: Draft<HousePlan>, design: Draft<Design>, now: Docs) => void

export interface Projects {
  list(): Promise<{ id: string; name: string; levels: number }[]>
  create(name: string): Promise<string>
  read(id: string): Promise<Docs>
  /** One edit, saved and shown to whoever has the project open; undoable. Edits to a project run
   *  one at a time, each on the result of the last: read what it needs from `now`, not beforehand. */
  change(id: string, edit: Edit): Promise<Docs>
  /** Takes back this connection's last edit. False when there is none, or when the project was
   *  edited by someone else since (their edit would be lost). */
  undo(id: string): Promise<boolean>
}

/** What a store needs below the editing: fetching and saving documents, and the live channel. */
export interface Backing {
  list: Projects['list']
  create: Projects['create']
  load(id: string): Promise<Docs>
  save(id: string, docs: Docs, which: { plan: boolean; design: boolean }): Promise<void>
  /** Connects to the project's live channel: calls `on` for others' edits, resolves with a sender,
   *  or null where there is none. */
  live?(id: string, on: (m: LiveIn) => void): Promise<{ send: (m: object) => void; open: () => boolean } | null>
}
type LiveIn = { type: 'patch'; target: 'plan' | 'design'; patches: Patch[] } | { type: 'state'; plan?: HousePlan; design?: Design }

const EMPTY: Design = { version: 2, items: [], rooms: {}, scenes: {}, walls: {}, addedWalls: [], openings: {}, addedOpenings: [] }
export const fresh = (d: Partial<Design> = {}): Design => {
  const { savedAt: _, ...rest } = { ...EMPTY, ...d, walls: d.walls ?? {}, addedWalls: d.addedWalls ?? [], openings: d.openings ?? {}, addedOpenings: d.addedOpenings ?? [] }
  return rest
}

interface Step { before: Docs; after: Docs; undo: Patch[] }
interface Session { docs: Docs; steps: Step[]; queue: Promise<unknown>; live: { send: (m: object) => void; open: () => boolean } | null }

/** Same content, whatever the key order (a document read back from the server may have another). */
const same = (a: unknown, b: unknown): boolean => {
  if (a === b) return true
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return false
  const ka = Object.keys(a).filter((k) => (a as Record<string, unknown>)[k] !== undefined), kb = Object.keys(b).filter((k) => (b as Record<string, unknown>)[k] !== undefined)
  return ka.length === kb.length && ka.every((k) => same((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]))
}

const split = (patches: Patch[], target: 'plan' | 'design') =>
  patches.filter((p) => p.path[0] === target).map((p) => ({ ...p, path: p.path.slice(1) }))

export function projects(io: Backing): Projects {
  const sessions = new Map<string, Session>()

  /** One operation at a time per project, in the order asked, on the project as it is now: kept up
   *  to date by the live channel while that is open, read again from the server otherwise. */
  const run = <T>(id: string, fn: (s: Session) => Promise<T>): Promise<T> => {
    let s = sessions.get(id)
    if (!s) sessions.set(id, (s = { docs: undefined as unknown as Docs, steps: [], queue: Promise.resolve(), live: null }))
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

  return {
    list: () => io.list(),
    create: (name) => io.create(name),
    read: (id) => run(id, async (s) => s.docs),
    change: (id, edit) => run(id, async (s) => {
      const before = s.docs
      const [after, patches, inverse] = produceWithPatches(before, (d) => { edit(d.plan, d.design, before) })
      if (!patches.length) return before
      await publish(id, s, after, patches)
      s.steps = [...s.steps.slice(-29), { before, after, undo: inverse }]
      return after
    }),
    undo: (id) => run(id, async (s) => {
      const last = s.steps.at(-1)
      if (!last || !same(last.after, s.docs)) return false
      s.steps = s.steps.slice(0, -1)
      await publish(id, s, last.before, last.undo)
      return true
    }),
  }
}

// ---- the crib server ---------------------------------------------------------------------------
export function server(base: string): Backing {
  const call = async <T>(path: string, init?: RequestInit): Promise<T> => {
    let r: Response
    try {
      r = await fetch(base + path, { ...init, headers: { 'content-type': 'application/json' }, signal: AbortSignal.timeout(15_000) })
    } catch {
      throw new Error(`crib is not running at ${base}: start it (cd backend && uv run crib-api), or set CRIB_URL`)
    }
    if (!r.ok) throw new Error(r.status === 404 ? 'no such project: list_projects gives their ids' : `crib answered ${r.status}: ${await r.text()}`)
    return r.json() as Promise<T>
  }
  const put = (path: string, body: unknown) => call(path, { method: 'PUT', body: JSON.stringify(body) })
  const at = (id: string) => `/api/houses/${encodeURIComponent(id)}`
  return {
    list: () => call('/api/houses'),
    create: async (name) => (await call<{ id: string }>('/api/houses', { method: 'POST', body: JSON.stringify({ name, levelName: t('Rez-de-chaussée') }) })).id,
    load: async (id) => {
      const [plan, design] = await Promise.all([call<HousePlan>(`${at(id)}/plan`), call<Design>(`${at(id)}/design`)])
      return { plan, design: fresh(design) }
    },
    save: async (id, docs, which) => {
      await Promise.all([which.plan && put(`${at(id)}/plan`, docs.plan), which.design && put(`${at(id)}/design`, docs.design)])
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
      ws.onmessage = (e) => {
        let m: { type?: string; count?: number }
        try { m = JSON.parse(String(e.data)) } catch { return }
        if (m.type === 'peers') { peers = m.count ?? 0; if (peers <= 1) settle() }
        if (m.type === 'patch' || m.type === 'state') on(m as LiveIn)
        if (m.type === 'state') settle()
      }
      ws.send(JSON.stringify({ type: 'hello' }))
      await state
      return { send: (m) => { if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(m)) }, open: () => ws.readyState === WebSocket.OPEN }
    },
  }
}

// ---- in memory, for tests ------------------------------------------------------------------------
export function memory(seed: Record<string, Docs> = {}): Backing & { docs: Record<string, Docs> } {
  const docs = { ...seed }
  return {
    docs,
    list: async () => Object.entries(docs).map(([id, d]) => ({ id, name: d.plan.name, levels: d.plan.levels.length })),
    create: async (name) => {
      const id = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'project'
      docs[id] = { plan: blankPlan(id, name, t('Rez-de-chaussée')), design: fresh() }
      return id
    },
    load: async (id) => { if (!docs[id]) throw new Error('no such project: list_projects gives their ids'); return docs[id] },
    save: async (id, d) => { docs[id] = d },
  }
}
