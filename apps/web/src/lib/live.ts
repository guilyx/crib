// Live editing with everyone who has the same project open (crib server only). Local edits go out
// as immer patches; other people's come in and are applied on top of the current state. The server
// just relays (backend/crib/api/live.py); files on disk are still written by the normal saves.
import type { Patch } from 'immer'
import type { Design, HousePlan } from './types'

export type LiveMessage =
  | { type: 'patch'; target: 'plan' | 'design'; patches: Patch[] }
  /** whole documents: after an undo, or for someone who just joined */
  | { type: 'state'; plan?: HousePlan; design?: Design }
  | { type: 'hello' }
  | { type: 'peers'; count: number }
  /** an agent (the MCP server) asking an open tab for what only a browser makes: pictures, 3D files */
  | { type: 'ask'; id: string; what: Ask; level?: string; samples?: number }
  /** the answer, base64, in parts when it is too big for one message */
  | { type: 'answer'; id: string; by: string; mimeType?: string; data?: string; part?: number; parts?: number; error?: string }

export type Ask = 'plan' | 'view' | 'render' | 'glb' | 'usdz'

export interface Live { send: (m: LiveMessage) => void; close: () => void }

export function connectLive(houseId: string, onMessage: (m: LiveMessage) => void, url = `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api/houses/${encodeURIComponent(houseId)}/live`): Live {
  let ws: WebSocket | null = null
  let closed = false
  let retry = 0
  const open = () => {
    ws = new WebSocket(url)
    // ask whoever is here for the latest state: their last edits may not be saved yet
    ws.onopen = () => { retry = 0; ws?.send(JSON.stringify({ type: 'hello' })) }
    ws.onmessage = (e) => { try { onMessage(JSON.parse(e.data as string) as LiveMessage) } catch { /* not ours */ } }
    ws.onclose = () => {
      ws = null
      if (closed) return
      onMessage({ type: 'peers', count: 0 })
      setTimeout(open, Math.min(30_000, 500 * 2 ** retry++)) // a laptop waking up, a server restart
    }
  }
  open()
  return {
    send: (m) => { if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(m)) },
    close: () => { closed = true; ws?.close() },
  }
}
