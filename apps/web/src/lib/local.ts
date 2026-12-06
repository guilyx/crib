// Projects kept in this browser, for when there is no crib server behind the page: the hosted app,
// a phone offline, `pnpm dev` without `pnpm api`. Same surface as the server API, so the rest of the
// app never asks which one it is talking to.
import type { Design, HousePlan } from './types'
import { blankPlan } from './blank'

/** The storage underneath: IndexedDB in the browser, a Map in tests. */
export interface KV {
  get<T>(store: 'houses' | 'files', key: string): Promise<T | undefined>
  put(store: 'houses' | 'files', key: string, value: unknown): Promise<void>
  del(store: 'houses' | 'files', key: string): Promise<void>
  /** keys starting with `prefix` */
  keys(store: 'houses' | 'files', prefix?: string): Promise<string[]>
}

interface Stored { plan: HousePlan; design?: Design }

const slug = (name: string) => name.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'projet'

const needsServer = () => Promise.reject(new Error('needs the crib server (pnpm api)'))

/** Object URLs of the files of opened projects, so `dataUrl` can stay synchronous. */
const urls = new Map<string, string>()
export const localFileUrl = (houseId: string, rel: string) => urls.get(`${houseId}/${rel}`)

export function createLocalApi(kv: KV) {
  const read = async (id: string) => {
    const h = await kv.get<Stored>('houses', id)
    if (!h) throw new Error(`project ${id} not found`)
    return h
  }
  const write = (id: string, h: Stored) => kv.put('houses', id, h)
  const loadFiles = async (id: string) => {
    for (const key of await kv.keys('files', `${id}/`)) {
      if (urls.has(key)) continue
      const blob = await kv.get<Blob>('files', key)
      if (blob) urls.set(key, URL.createObjectURL(blob))
    }
  }

  return {
    houses: async () => {
      const out: { id: string; name: string; levels: number }[] = []
      for (const id of (await kv.keys('houses')).sort()) {
        const h = await kv.get<Stored>('houses', id)
        if (h) out.push({ id, name: h.plan.name, levels: h.plan.levels.length })
      }
      return out
    },
    createHouse: async (body: { name: string; copyFrom?: string; levelName?: string }) => {
      const name = body.name.trim() || 'Nouveau projet'
      const taken = new Set(await kv.keys('houses'))
      let id = slug(name)
      for (let n = 2; taken.has(id); n++) id = `${slug(name)}-${n}`
      if (body.copyFrom) {
        const src = await read(body.copyFrom)
        await write(id, { plan: { ...structuredClone(src.plan), id, name }, design: src.design && structuredClone(src.design) })
        for (const key of await kv.keys('files', `${body.copyFrom}/`)) {
          await kv.put('files', `${id}/${key.slice(body.copyFrom.length + 1)}`, await kv.get('files', key))
        }
      } else {
        await write(id, { plan: blankPlan(id, name, body.levelName) })
      }
      return { id, name }
    },
    renameHouse: async (id: string, name: string) => {
      const h = await read(id)
      await write(id, { ...h, plan: { ...h.plan, name } })
      return { ok: true, name }
    },
    deleteHouse: async (id: string) => {
      await kv.del('houses', id)
      for (const key of await kv.keys('files', `${id}/`)) {
        const u = urls.get(key)
        if (u) { URL.revokeObjectURL(u); urls.delete(key) }
        await kv.del('files', key)
      }
      return { ok: true }
    },
    plan: async (id: string) => {
      const h = await read(id)
      await loadFiles(id) // drawings must resolve the moment the plan is shown
      return h.plan
    },
    savePlan: async (id: string, plan: HousePlan) => { const h = await read(id); await write(id, { ...h, plan }); return { ok: true } },
    design: async (id: string) => {
      const d = (await read(id)).design
      if (!d) throw new Error('no design yet')
      return d
    },
    saveDesign: async (id: string, design: Design) => {
      const h = await read(id)
      await write(id, { ...h, design })
      return { ok: true, savedAt: design.savedAt ?? Date.now() / 1000 }
    },
    photos: async () => [] as string[],
    uploadDrawings: async (id: string, files: File[]) => {
      const h = await read(id)
      const saved: { id: string; name: string; file: string }[] = []
      let drawings = h.plan.drawings ?? []
      for (const f of files) {
        if (!/\.(png|jpe?g|webp|gif)$/i.test(f.name) && !f.type.startsWith('image/')) continue
        const file = `plans/${f.name.replace(/[^\w.-]+/g, '_')}`
        await kv.put('files', `${id}/${file}`, f)
        const old = urls.get(`${id}/${file}`)
        if (old) URL.revokeObjectURL(old)
        urls.delete(`${id}/${file}`)
        const entry = { id: Math.random().toString(36).slice(2, 10), name: f.name.replace(/\.[^.]+$/, ''), file }
        drawings = [...drawings.filter((d) => d.file !== file), entry]
        saved.push(entry)
      }
      await write(id, { ...h, plan: { ...h.plan, drawings } })
      await loadFiles(id)
      return { saved }
    },
    uploadModel: async (id: string, file: File) => {
      if (new TextDecoder().decode(await file.slice(0, 4).arrayBuffer()) !== 'glTF') throw new Error('a .glb file (binary glTF) is expected')
      const rel = `models/${Math.random().toString(36).slice(2, 14)}.glb`
      await kv.put('files', `${id}/${rel}`, file)
      await loadFiles(id)
      return { file: rel }
    },
    /** Read a calibrated drawing into walls, rooms and openings, in a worker: no server needed. */
    vectorize: async (id: string, body: { drawing: string; metresPerPx: number; origin: [number, number] }) => {
      const d = (await read(id)).plan.drawings?.find((x) => x.id === body.drawing)
      const blob = d && await kv.get<Blob>('files', `${id}/${d.file}`)
      if (!blob) throw new Error(`drawing ${body.drawing} not found`)
      const { vectorizeInWorker } = await import('./vectorize')
      return vectorizeInWorker(blob, { metresPerPx: body.metresPerPx, origin: body.origin })
    },
    // photo capture and Gaussian splats need the Python pipeline
    scenes: async () => [],
    deleteScene: needsServer,
    media: async () => [],
    upload: needsServer,
    reconstruct: needsServer,
    jobs: async () => [],
    job: needsServer,
    cancel: needsServer,
    system: async () => ({ cuda: false, gpu: null, gsplat: false, brush: false }),
    network: async () => ({ addresses: [] as string[] }),
  }
}

// ---- IndexedDB -----------------------------------------------------------------------------
let dbp: Promise<IDBDatabase> | null = null
const db = () => (dbp ??= new Promise<IDBDatabase>((resolve, reject) => {
  const r = indexedDB.open('crib', 1)
  r.onupgradeneeded = () => { r.result.createObjectStore('houses'); r.result.createObjectStore('files') }
  r.onsuccess = () => resolve(r.result)
  r.onerror = () => reject(r.error)
}))
const done = <T>(r: IDBRequest<T>) => new Promise<T>((resolve, reject) => { r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error) })
const os = async (name: 'houses' | 'files', mode: IDBTransactionMode = 'readonly') => (await db()).transaction(name, mode).objectStore(name)

export const idb: KV = {
  get: async <T>(s: 'houses' | 'files', key: string) => done((await os(s)).get(key)) as Promise<T | undefined>,
  put: async (s, key, value) => { await done((await os(s, 'readwrite')).put(value, key)) },
  del: async (s, key) => { await done((await os(s, 'readwrite')).delete(key)) },
  keys: async (s, prefix = '') => {
    const range = prefix ? IDBKeyRange.bound(prefix, `${prefix}￿`) : undefined
    return (await done((await os(s)).getAllKeys(range))).map(String)
  },
}
