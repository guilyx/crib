import { useEffect, useState } from 'react'
import { demoClock, segmentAt } from '../demo'

/** Captions for the cinematic demo. */
export function DemoOverlay() {
  const [t, setT] = useState(0)
  useEffect(() => {
    let raf = 0
    const tick = () => { setT(demoClock.t); raf = requestAnimationFrame(tick) }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [])
  const { seg, u } = segmentAt(t)
  const fade = Math.min(1, u * 6, (1 - u) * 6)
  const big = seg.caption === 'CRIB'
  return (
    <div className="absolute inset-0 z-40 pointer-events-none">
      <div className="absolute inset-x-0 bottom-0 h-1/3 bg-gradient-to-t from-black/70 to-transparent" />
      <div className="absolute left-10 bottom-12" style={{ opacity: fade, transform: `translateY(${(1 - fade) * 12}px)`, transition: 'opacity 80ms' }}>
        <div style={{ fontSize: big ? 64 : 34, fontWeight: 800, letterSpacing: big ? 4 : -0.5, color: big ? '#f5b942' : '#fff', textShadow: '0 2px 12px rgba(0,0,0,0.6)', lineHeight: 1.05 }}>{seg.caption}</div>
        {seg.sub && <div style={{ fontSize: 20, color: '#e8eaf0', marginTop: 8, textShadow: '0 1px 8px rgba(0,0,0,0.6)' }}>{seg.sub}</div>}
      </div>
      <div className="absolute right-6 bottom-6 text-xs text-white/60 font-mono">crib · local · open source</div>
    </div>
  )
}
