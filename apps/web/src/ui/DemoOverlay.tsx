import { useEffect, useState } from 'react'
import { demoClock, photoFadeAt, segmentAt } from '../demo'
import { useStore } from '../store/useStore'
import { dataUrl } from '../lib/api'
import { Logo } from './Logo'

/** Captions for the cinematic demo. */
export function DemoOverlay() {
  const [t, setT] = useState(0)
  useEffect(() => {
    let raf = 0
    const tick = () => { setT(demoClock.t); raf = requestAnimationFrame(tick) }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [])
  const houseId = useStore((s) => s.houseId)
  const { seg, u } = segmentAt(t)
  const fade = Math.min(1, u * 6, (1 - u) * 6)
  const shot = photoFadeAt(t)
  const big = seg.caption === 'CRIB'
  return (
    <div className="absolute inset-0 z-40 pointer-events-none">
      {/* the source photo, matched to the render's optics, dissolving into the splat */}
      {shot && shot.opacity > 0.001 && (
        <div className="absolute inset-0 flex items-center justify-center overflow-hidden">
          <div className="absolute inset-0 bg-black" style={{ opacity: shot.opacity * 0.9 }} />
          <img src={shot.src} alt="" style={{ height: '100%', width: 'auto', opacity: shot.opacity, position: 'relative' }} />
        </div>
      )}
      <div className="absolute inset-x-0 bottom-0 h-1/3 bg-gradient-to-t from-black/70 to-transparent" />
      <div className="absolute left-10 bottom-12" style={{ opacity: fade, transform: `translateY(${(1 - fade) * 12}px)`, transition: 'opacity 80ms' }}>
        {/* the title card shows the logo; other captions are set in the display face */}
        {big ? <Logo size={72} className="text-white drop-shadow-[0_2px_12px_rgba(0,0,0,0.6)]" />
          : <div className="display" style={{ fontSize: 34, color: '#fff', textShadow: '0 2px 12px rgba(0,0,0,0.6)' }}>{seg.caption}</div>}
        {seg.sub && <div style={{ fontSize: 20, color: '#e8eaf0', marginTop: 8, textShadow: '0 1px 8px rgba(0,0,0,0.6)' }}>{seg.sub}</div>}
      </div>
      {seg.photos && houseId && (
        <div className="absolute inset-x-0 top-0 h-2/3 flex items-center justify-center">
          <div className="grid grid-cols-5 gap-3 px-16" style={{ opacity: fade }}>
            {seg.photos.map((p, i) => (
              <img key={p} src={dataUrl(houseId, p)} alt="" className="rounded-lg shadow-2xl object-cover"
                style={{ width: 190, height: 140, transform: `rotate(${((i * 7) % 5) - 2}deg) translateY(${(1 - Math.min(1, u * 5 - i * 0.25)) * 40}px)`, opacity: Math.min(1, Math.max(0, u * 5 - i * 0.25)) }} />
            ))}
          </div>
        </div>
      )}
      <div className="absolute right-6 bottom-6 text-xs text-white/60">crib · local · open source</div>
    </div>
  )
}
