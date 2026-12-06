// Module worker: decode a plan image and vectorise it off the main thread. Started by index.ts.

import { toGray, vectorize, type VectorizeOptions, type VectorizeResult } from './vectorize'

export interface VectorizeRequest extends VectorizeOptions {
  id: number
  blob: Blob
}

export type VectorizeResponse = { id: number; result: VectorizeResult } | { id: number; error: string }

// the app compiles against the DOM lib, not the worker one: name the two members used here
const scope = self as unknown as {
  onmessage: ((e: MessageEvent<VectorizeRequest>) => void) | null
  postMessage(message: VectorizeResponse): void
}

scope.onmessage = async (e) => {
  const { id, blob, ...opt } = e.data
  try {
    scope.postMessage({ id, result: await read(blob, opt) })
  } catch (err) {
    scope.postMessage({ id, error: err instanceof Error ? err.message : String(err) })
  }
}

async function read(blob: Blob, opt: VectorizeOptions): Promise<VectorizeResult> {
  let bmp: ImageBitmap
  try {
    // the stored pixel values, as OpenCV reads them: no colour management, EXIF rotation applied
    bmp = await createImageBitmap(blob, { colorSpaceConversion: 'none', premultiplyAlpha: 'none', imageOrientation: 'from-image' })
  } catch {
    throw new Error('cannot read the image')
  }
  const { width, height } = bmp
  const ctx = new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true })
  if (!ctx) throw new Error('cannot read the image')
  ctx.drawImage(bmp, 0, 0)
  bmp.close()
  const { data } = ctx.getImageData(0, 0, width, height)
  return vectorize(toGray(data, width, height), width, height, opt)
}
