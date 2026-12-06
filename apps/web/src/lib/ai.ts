// Local AI on this computer, when there is some: Ollama for words and pictures, ComfyUI for images.
// Nothing leaves the machine, nothing is required: without them crib works as before.
import { t } from './i18n'
import './i18n.ai'

export interface AISettings { ollama: string; model: string; comfy: string; workflow: string }
const KEY = 'crib:ai'
const DEFAULTS: AISettings = { ollama: 'http://localhost:11434', model: '', comfy: 'http://localhost:8188', workflow: '' }

export function aiSettings(): AISettings {
  try { return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') } } catch { return DEFAULTS }
}
export const saveAISettings = (p: Partial<AISettings>) => localStorage.setItem(KEY, JSON.stringify({ ...aiSettings(), ...p }))

// A service that is not running refuses at once; the timeout is for a host that never answers. It
// ends with the headers: reading the body may wait for a main thread busy building the 3D view.
const get = async <T>(url: string, ms = 5000): Promise<T> => {
  const stop = new AbortController(), id = setTimeout(() => stop.abort(), ms)
  const r = await fetch(url, { signal: stop.signal }).finally(() => clearTimeout(id))
  if (!r.ok) throw new Error(`${r.status} ${await r.text()}`)
  return r.json() as Promise<T>
}

// ---- Ollama ----------------------------------------------------------------------------------
/** The models Ollama has, each with whether it reads images; null when Ollama does not answer. */
export async function ollamaModels(base = aiSettings().ollama): Promise<{ name: string; vision: boolean }[] | null> {
  try {
    const { models } = await get<{ models: { name: string }[] }>(`${base}/api/tags`)
    return await Promise.all(models.map(async ({ name }) => {
      const r = await fetch(`${base}/api/show`, { method: 'POST', body: JSON.stringify({ model: name }) })
      const caps = r.ok ? ((await r.json()) as { capabilities?: string[] }).capabilities ?? [] : []
      return { name, vision: caps.includes('vision') }
    }))
  } catch { return null }
}

/** One answer from the local model, as JSON that matches `schema` (Ollama structured outputs).
 *  `images` (base64, no data: prefix) need a model that reads them. */
export async function askJSON<T>(prompt: string, schema: object, images?: string[]): Promise<T> {
  const { ollama, model } = aiSettings()
  const models = await ollamaModels(ollama)
  if (!models) throw new Error(t('Ollama ne répond pas sur {url}', { url: ollama }))
  const pick = images ? models.find((m) => m.vision && (!model || m.name === model)) ?? models.find((m) => m.vision) : models.find((m) => m.name === model) ?? models[0]
  if (!pick) throw new Error(images ? t('Aucun modèle Ollama ne lit les images (ex. ollama pull qwen2.5vl)') : t('Aucun modèle Ollama installé (ex. ollama pull qwen3)'))
  const r = await fetch(`${ollama}/api/chat`, {
    method: 'POST',
    body: JSON.stringify({ model: pick.name, stream: false, format: schema, options: { temperature: 0 }, messages: [{ role: 'user', content: prompt, ...(images && { images }) }] }),
  })
  if (!r.ok) throw new Error(`Ollama: ${r.status} ${await r.text()}`)
  return JSON.parse(((await r.json()) as { message: { content: string } }).message.content) as T
}

// ---- ComfyUI ---------------------------------------------------------------------------------
type Node = { class_type: string; inputs: Record<string, unknown> }
export type Workflow = Record<string, Node>

/** Whether ComfyUI answers, and the checkpoints and ControlNets it has. */
export async function comfyModels(base = aiSettings().comfy): Promise<{ checkpoints: string[]; controlnets: string[] } | null> {
  const list = async (node: string, input: string) =>
    ((await get<Record<string, { input: { required: Record<string, [string[]]> } }>>(`${base}/object_info/${node}`))[node]?.input.required[input]?.[0] ?? [])
  try { return { checkpoints: await list('CheckpointLoaderSimple', 'ckpt_name'), controlnets: await list('ControlNetLoader', 'control_net_name') } } catch { return null }
}

/** A text-to-image graph held to the room's geometry by a depth ControlNet (and an edge one when
 *  there is one), from the models this ComfyUI has. Only core nodes. */
export function defaultWorkflow(m: { checkpoints: string[]; controlnets: string[] }, size: [number, number]): Workflow {
  const ckpt = m.checkpoints.find((n) => /xl/i.test(n)) ?? m.checkpoints[0]
  const depth = m.controlnets.find((n) => /depth/i.test(n)) ?? m.controlnets.find((n) => /union|promax/i.test(n))
  if (!ckpt) throw new Error(t('ComfyUI n’a aucun modèle (dossier models/checkpoints)'))
  if (!depth) throw new Error(t('ComfyUI n’a pas de ControlNet de profondeur (dossier models/controlnet)'))
  const edges = m.controlnets.find((n) => /canny|lineart|edge|mlsd/i.test(n))
  const wf: Workflow = {
    ckpt: { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: ckpt } },
    pos: { class_type: 'CLIPTextEncode', inputs: { text: '{{prompt}}', clip: ['ckpt', 1] } },
    neg: { class_type: 'CLIPTextEncode', inputs: { text: 'blurry, distorted, deformed walls, extra windows, text, watermark', clip: ['ckpt', 1] } },
    depthImg: { class_type: 'LoadImage', inputs: { image: '{{depth}}' } },
    depthNet: { class_type: 'ControlNetLoader', inputs: { control_net_name: depth } },
    depthCn: { class_type: 'ControlNetApplyAdvanced', inputs: { positive: ['pos', 0], negative: ['neg', 0], control_net: ['depthNet', 0], image: ['depthImg', 0], strength: 0.85, start_percent: 0, end_percent: 0.9 } },
    latent: { class_type: 'EmptyLatentImage', inputs: { width: size[0], height: size[1], batch_size: 1 } },
    sample: { class_type: 'KSampler', inputs: { model: ['ckpt', 0], positive: ['depthCn', 0], negative: ['depthCn', 1], latent_image: ['latent', 0], seed: '{{seed}}', steps: 28, cfg: 6, sampler_name: 'dpmpp_2m', scheduler: 'karras', denoise: 1 } },
    decode: { class_type: 'VAEDecode', inputs: { samples: ['sample', 0], vae: ['ckpt', 2] } },
    save: { class_type: 'SaveImage', inputs: { images: ['decode', 0], filename_prefix: 'crib' } },
  }
  if (/union|promax/i.test(depth) && !/depth/i.test(depth)) {
    wf.depthType = { class_type: 'SetUnionControlNetType', inputs: { control_net: ['depthNet', 0], type: 'depth' } }
    wf.depthCn.inputs.control_net = ['depthType', 0]
  }
  if (edges) {
    wf.edgeImg = { class_type: 'LoadImage', inputs: { image: '{{edges}}' } }
    wf.edgeNet = { class_type: 'ControlNetLoader', inputs: { control_net_name: edges } }
    wf.edgeCn = { class_type: 'ControlNetApplyAdvanced', inputs: { positive: ['depthCn', 0], negative: ['depthCn', 1], control_net: ['edgeNet', 0], image: ['edgeImg', 0], strength: 0.6, start_percent: 0, end_percent: 0.7 } }
    wf.sample.inputs.positive = ['edgeCn', 0]
    wf.sample.inputs.negative = ['edgeCn', 1]
  }
  return wf
}

/** `{{name}}` placeholders filled in, in any workflow (the user's own, exported "API format"). */
export function fill(wf: Workflow, values: Record<string, string | number>): Workflow {
  const walk = (v: unknown): unknown => {
    if (typeof v === 'string') {
      const whole = /^\{\{(\w+)\}\}$/.exec(v)
      if (whole && whole[1] in values) return values[whole[1]] // a seed stays a number
      return v.replace(/\{\{(\w+)\}\}/g, (m, k: string) => (k in values ? String(values[k]) : m))
    }
    if (Array.isArray(v)) return v.map(walk)
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)]))
    return v
  }
  return walk(wf) as Workflow
}

/** Restyles a view: uploads its maps, runs the workflow, returns the first image it saves. */
export async function comfyRestyle(maps: Record<string, Blob>, prompt: string, size: [number, number], onStatus?: (s: string) => void): Promise<Blob> {
  const { comfy: base, workflow } = aiSettings()
  const names: Record<string, string> = {}
  for (const [k, blob] of Object.entries(maps)) {
    const f = new FormData()
    f.append('image', new File([blob], `crib-${k}.png`, { type: 'image/png' }))
    f.append('overwrite', 'true')
    const r = await fetch(`${base}/upload/image`, { method: 'POST', body: f })
    if (!r.ok) throw new Error(`ComfyUI: ${r.status} ${await r.text()}`)
    names[k] = ((await r.json()) as { name: string }).name
  }
  const graph = workflow ? JSON.parse(workflow) as Workflow : defaultWorkflow((await comfyModels(base)) ?? { checkpoints: [], controlnets: [] }, size)
  const wf = fill(graph, { ...names, prompt, seed: Math.floor(Math.random() * 2 ** 31) })
  const r = await fetch(`${base}/prompt`, { method: 'POST', body: JSON.stringify({ prompt: wf }) })
  if (!r.ok) throw new Error(`ComfyUI: ${r.status} ${await r.text()}`)
  const { prompt_id: id } = (await r.json()) as { prompt_id: string }
  for (let i = 0; i < 900; i++) { // up to 15 min: a big model on a small GPU
    onStatus?.(t('génération… {s} s', { s: i }))
    const h = (await get<Record<string, { outputs: Record<string, { images?: { filename: string; subfolder: string; type: string }[] }>; status?: { status_str?: string } }>>(`${base}/history/${id}`))[id]
    if (h?.status?.status_str === 'error') throw new Error(t('ComfyUI a échoué : voir sa console'))
    const img = h && Object.values(h.outputs).flatMap((o) => o.images ?? [])[0]
    if (img) return (await fetch(`${base}/view?${new URLSearchParams(img)}`)).blob()
    await new Promise((ok) => setTimeout(ok, 1000))
  }
  throw new Error(t('ComfyUI ne répond plus'))
}
