import type { Design, HousePlan, Job, MediaBatch, SceneMeta } from './types'

const base = ''

async function j<T>(url: string, init?: RequestInit): Promise<T> {
  const r = await fetch(base + url, init)
  if (!r.ok) throw new Error(`${init?.method ?? 'GET'} ${url} → ${r.status} ${await r.text()}`)
  return r.json()
}
const json = (method: string, body: unknown): RequestInit => ({
  method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
})

export const api = {
  houses: () => j<{ id: string; name: string; levels: number }[]>('/api/houses'),
  createHouse: (body: { name: string; copyFrom?: string; levelName?: string }) => j<{ id: string; name: string }>('/api/houses', json('POST', body)),
  renameHouse: (id: string, name: string) => j<{ ok: boolean; name: string }>(`/api/houses/${id}`, json('PATCH', { name })),
  deleteHouse: (id: string) => j<{ ok: boolean }>(`/api/houses/${id}`, { method: 'DELETE' }),
  plan: (id: string) => j<HousePlan>(`/api/houses/${id}/plan`),
  savePlan: (id: string, plan: HousePlan, opts: { keepalive?: boolean } = {}) => j(`/api/houses/${id}/plan`, { ...json('PUT', plan), ...opts }),
  design: (id: string) => j<Design>(`/api/houses/${id}/design`),
  saveDesign: (id: string, d: Design, opts: { keepalive?: boolean } = {}) => j<{ ok: boolean; savedAt: number }>(`/api/houses/${id}/design`, { ...json('PUT', d), ...opts }),
  photos: (id: string) => j<string[]>(`/api/houses/${id}/photos`),
  vectorize: (id: string, body: { drawing: string; metresPerPx: number; origin: [number, number] }) =>
    j<{ walls: unknown[]; rooms: unknown[]; openings: unknown[]; notes: string[] }>(`/api/houses/${id}/vectorize`, json('POST', body)),
  uploadDrawings: (id: string, files: File[]) => {
    const fd = new FormData()
    for (const f of files) fd.append('files', f)
    return j<{ saved: { id: string; name: string; file: string }[] }>(`/api/houses/${id}/drawings`, { method: 'POST', body: fd })
  },
  scenes: (id: string) => j<SceneMeta[]>(`/api/houses/${id}/scenes`),
  deleteScene: (id: string, name: string) => j(`/api/houses/${id}/scenes/${name}`, { method: 'DELETE' }),
  media: (id: string) => j<MediaBatch[]>(`/api/houses/${id}/media`),
  upload: async (id: string, batch: string, files: File[], onProgress?: (p: number) => void) =>
    new Promise<{ saved: string[] }>((resolve, reject) => {
      const fd = new FormData()
      files.forEach((f) => fd.append('files', f, f.name))
      const xhr = new XMLHttpRequest()
      xhr.open('POST', `${base}/api/houses/${id}/media/${batch}`)
      xhr.upload.onprogress = (e) => e.lengthComputable && onProgress?.(e.loaded / e.total)
      xhr.onload = () => (xhr.status < 300 ? resolve(JSON.parse(xhr.responseText)) : reject(new Error(xhr.responseText)))
      xhr.onerror = () => reject(new Error('upload failed'))
      xhr.send(fd)
    }),
  reconstruct: (id: string, body: { name: string; batches: string[]; fps?: number; max_size?: number; iters?: number; sh_degree?: number; stages?: string[]; backend?: string; room?: string | null }) =>
    j<Job>(`/api/houses/${id}/reconstruct`, json('POST', body)),
  jobs: () => j<Job[]>('/api/jobs'),
  job: (jid: string) => j<Job>(`/api/jobs/${jid}`),
  cancel: (jid: string) => j<Job>(`/api/jobs/${jid}/cancel`, { method: 'POST' }),
  system: () => j<{ cuda: boolean; gpu: string | null; gsplat: boolean }>('/api/system'),
  network: () => j<{ addresses: string[] }>('/api/network'),
}

export const dataUrl = (houseId: string, rel: string) => `/data/houses/${houseId}/${rel}`
