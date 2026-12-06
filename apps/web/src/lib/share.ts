// Share links: the whole project (building + furniture) packed into the URL's #fragment. The
// fragment never reaches a server, so a link works from the hosted app, from a laptop on the Wi-Fi
// or from a file, and nobody but the people holding it can read it. Reference drawings and photos
// are files, not data, and stay behind.
import type { Design, HousePlan } from './types'

export interface Shared { plan: HousePlan; design: Design }
const KEY = 'share'

/** Millimetres are plenty for a home, and they make the JSON (and so the link) much shorter. */
const round = (_k: string, v: unknown) => (typeof v === 'number' && !Number.isInteger(v) ? Math.round(v * 1000) / 1000 : v)

async function pipe(bytes: Uint8Array, stream: CompressionStream | DecompressionStream) {
  return new Uint8Array(await new Response(new Blob([bytes as BlobPart]).stream().pipeThrough(stream)).arrayBuffer())
}

const b64url = (b: Uint8Array) => {
  let s = ''
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000))
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}
const unb64url = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))

export async function encodeShare({ plan, design }: Shared): Promise<string> {
  const lean = { plan: { ...plan, drawings: [], photos: {} }, design: { ...design, scenes: {}, savedAt: undefined } }
  return b64url(await pipe(new TextEncoder().encode(JSON.stringify(lean, round)), new CompressionStream('deflate-raw')))
}

export async function decodeShare(data: string): Promise<Shared> {
  const json = new TextDecoder().decode(await pipe(unb64url(data), new DecompressionStream('deflate-raw')))
  const out = JSON.parse(json) as Shared
  if (!out.plan?.levels?.length || !Array.isArray(out.design?.items)) throw new Error('not a crib project')
  return out
}

export async function shareUrl(project: Shared, base = `${location.origin}${location.pathname}`) {
  return `${base}#${KEY}=${await encodeShare(project)}`
}

/** The packed project in a URL's fragment, if any. */
export const sharedIn = (hash: string) => new URLSearchParams(hash.replace(/^#/, '')).get(KEY)
