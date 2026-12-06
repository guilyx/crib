// Read a plan image into walls, rooms and openings in a background worker, so a large drawing never
// freezes the editor and no backend is needed. Only types are imported here: the vectoriser itself
// lands in the worker's chunk, not the app's.

import type { VectorizeOptions, VectorizeResult } from './vectorize'
import type { VectorizeRequest, VectorizeResponse } from './worker'

export type { Tuning, VectorizeOptions, VectorizeResult } from './vectorize'

type Pending = { resolve: (r: VectorizeResult) => void; reject: (e: Error) => void }

let worker: Worker | null = null
let lastId = 0
const pending = new Map<number, Pending>()

function start(): Worker {
  const w = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
  w.onmessage = (e: MessageEvent<VectorizeResponse>) => {
    const p = pending.get(e.data.id)
    if (!p) return
    pending.delete(e.data.id)
    if ('error' in e.data) p.reject(new Error(e.data.error))
    else p.resolve(e.data.result)
  }
  // a worker that failed to load or died takes its requests with it; the next call starts a new one
  w.onerror = (e) => {
    e.preventDefault()
    for (const p of pending.values()) p.reject(new Error(e.message || 'the plan reader stopped'))
    pending.clear()
    w.terminate()
    if (worker === w) worker = null
  }
  return w
}

/** Vectorise a plan image (any format the browser decodes). Resolves to the same shape as the
 *  backend's POST /vectorize; rejects with "cannot read the image" for something that is not one. */
export function vectorizeInWorker(blob: Blob, opts: VectorizeOptions): Promise<VectorizeResult> {
  const w = (worker ??= start())
  const id = ++lastId
  return new Promise<VectorizeResult>((resolve, reject) => {
    pending.set(id, { resolve, reject })
    w.postMessage({ ...opts, id, blob } satisfies VectorizeRequest)
  })
}
