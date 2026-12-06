import { afterEach, describe, expect, it, vi } from 'vitest'
import { askJSON, comfyRestyle, defaultWorkflow, fill, ollamaModels, saveAISettings } from './ai'

type Handler = (url: string, init?: RequestInit) => unknown
const json = (v: unknown) => new Response(JSON.stringify(v), { headers: { 'content-type': 'application/json' } })
/** A fake local server: each route answers with a value, or a function of the request. */
function serve(routes: Record<string, Handler | object>) {
  const calls: { url: string; body?: unknown }[] = []
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    calls.push({ url, body: init?.body })
    const key = Object.keys(routes).find((k) => url.includes(k))
    if (!key) throw new TypeError('Failed to fetch')
    const h = routes[key], out = typeof h === 'function' ? (h as Handler)(url, init) : h
    return out instanceof Response ? out : json(out)
  }))
  return calls
}
afterEach(() => { vi.unstubAllGlobals(); localStorage.clear() })

describe('Ollama', () => {
  it('is reported missing when it does not answer', async () => {
    serve({})
    expect(await ollamaModels()).toBeNull()
  })

  it('answers in the schema asked for, with a model that reads images when there are images', async () => {
    const calls = serve({
      '/api/tags': { models: [{ name: 'qwen3:8b' }, { name: 'qwen2.5vl:7b' }] },
      '/api/show': (_u, init) => ({ capabilities: String(init?.body).includes('vl') ? ['completion', 'vision'] : ['completion'] }),
      '/api/chat': { message: { content: '{"label":"Cuisine"}' } },
    })
    expect(await askJSON('Which room?', { type: 'object' }, ['AAAA'])).toEqual({ label: 'Cuisine' })
    const chat = JSON.parse(String(calls.find((c) => c.url.endsWith('/api/chat'))!.body))
    expect(chat).toMatchObject({ model: 'qwen2.5vl:7b', stream: false, format: { type: 'object' }, messages: [{ images: ['AAAA'] }] })
    saveAISettings({ model: 'qwen3:8b' })
    await askJSON('Add a sofa', {})
    expect(JSON.parse(String(calls.at(-1)!.body)).model).toBe('qwen3:8b')
  })

  it('says which model to pull when none reads images', async () => {
    serve({ '/api/tags': { models: [{ name: 'qwen3:8b' }] }, '/api/show': { capabilities: ['completion'] } })
    await expect(askJSON('?', {}, ['AAAA'])).rejects.toThrow(/ollama pull/)
  })
})

describe('ComfyUI', () => {
  it('builds a graph from the models it has: depth always, edges when there is a model for them', () => {
    const wf = defaultWorkflow({ checkpoints: ['sd15.safetensors', 'juggernautXL.safetensors'], controlnets: ['xinsir-union-promax.safetensors', 'canny-sdxl.safetensors'] }, [1024, 768])
    expect(wf.ckpt.inputs.ckpt_name).toBe('juggernautXL.safetensors')
    expect(wf.depthType.inputs.type).toBe('depth') // a union model told which control it gets
    expect(wf.sample.inputs.positive).toEqual(['edgeCn', 0])
    expect(wf.latent.inputs).toMatchObject({ width: 1024, height: 768 })
    expect(() => defaultWorkflow({ checkpoints: ['a'], controlnets: [] }, [8, 8])).toThrow(/ControlNet/)
  })

  it('fills placeholders anywhere in a workflow, keeping numbers numbers', () => {
    const wf = fill({ a: { class_type: 'X', inputs: { text: 'a {{prompt}} room', seed: '{{seed}}', img: '{{depth}}', keep: '{{other}}' } } }, { prompt: 'japandi', seed: 7, depth: 'd.png' })
    expect(wf.a.inputs).toEqual({ text: 'a japandi room', seed: 7, img: 'd.png', keep: '{{other}}' })
  })

  it('uploads the maps, queues the graph and returns the image it saved', async () => {
    let polls = 0
    const calls = serve({
      '/object_info/CheckpointLoaderSimple': { CheckpointLoaderSimple: { input: { required: { ckpt_name: [['xl.safetensors']] } } } },
      '/object_info/ControlNetLoader': { ControlNetLoader: { input: { required: { control_net_name: [['depth.safetensors']] } } } },
      '/upload/image': (_u, init) => ({ name: ((init!.body as FormData).get('image') as File).name }),
      '/prompt': { prompt_id: 'p1' },
      '/history/p1': () => (++polls < 2 ? {} : { p1: { outputs: { save: { images: [{ filename: 'crib_0001.png', subfolder: '', type: 'output' }] } } } }),
      '/view': () => new Response(new Blob(['PNG'], { type: 'image/png' })),
    })
    vi.useFakeTimers({ toFake: ['setTimeout'] })
    const out = comfyRestyle({ depth: new Blob(['d']), edges: new Blob(['e']) }, 'a japandi living room', [1024, 768])
    await vi.runAllTimersAsync()
    expect(await (await out).text()).toBe('PNG')
    vi.useRealTimers()
    const graph = JSON.parse(String(calls.find((c) => c.url.endsWith('/prompt'))!.body)).prompt
    expect(graph.depthImg.inputs.image).toBe('crib-depth.png')
    expect(graph.pos.inputs.text).toBe('a japandi living room')
    expect(typeof graph.sample.inputs.seed).toBe('number')
    expect(calls.at(-1)!.url).toContain('filename=crib_0001.png')
  })
})
