import { afterEach, describe, expect, it, vi } from 'vitest'
import { connectLive, type LiveMessage } from './live'

class FakeSocket {
  static all: FakeSocket[] = []
  static OPEN = 1
  readyState = 0
  sent: string[] = []
  onopen?: () => void
  onmessage?: (e: { data: string }) => void
  onclose?: () => void
  url: string
  constructor(url: string) { this.url = url; FakeSocket.all.push(this) }
  send(s: string) { this.sent.push(s) }
  close() { this.readyState = 3; this.onclose?.() }
  open() { this.readyState = 1; this.onopen?.() }
}

describe('live connection', () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); FakeSocket.all = [] })

  it('says hello on connect, relays messages and reconnects after a drop', () => {
    vi.useFakeTimers()
    vi.stubGlobal('WebSocket', FakeSocket)
    const got: LiveMessage[] = []
    const live = connectLive('my house', (m) => got.push(m), 'ws://x/api/houses/my%20house/live')
    const ws = FakeSocket.all[0]
    live.send({ type: 'hello' }) // not open yet: dropped rather than queued (saves cover it)
    expect(ws.sent).toEqual([])
    ws.open()
    expect(JSON.parse(ws.sent[0])).toEqual({ type: 'hello' })
    ws.onmessage?.({ data: '{"type":"peers","count":2}' })
    ws.onmessage?.({ data: 'garbage' })
    expect(got).toEqual([{ type: 'peers', count: 2 }])
    ws.close()
    expect(got.at(-1)).toEqual({ type: 'peers', count: 0 })
    vi.advanceTimersByTime(600)
    expect(FakeSocket.all).toHaveLength(2)
    live.close()
    vi.advanceTimersByTime(60_000)
    expect(FakeSocket.all).toHaveLength(2) // closed on purpose: no more retries
  })
})
