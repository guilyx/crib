import { useRef } from 'react'
import { input } from '../three/Controls'

/** Touch joystick (left thumb) for the first-person tour on phones. */
export function Joystick() {
  const knob = useRef<HTMLDivElement>(null)
  const origin = useRef<{ x: number; y: number } | null>(null)
  const R = 40
  const set = (dx: number, dy: number) => {
    const len = Math.hypot(dx, dy)
    const k = len > R ? R / len : 1
    dx *= k; dy *= k
    input.move.x = dx / R
    input.move.y = -dy / R
    if (knob.current) knob.current.style.transform = `translate(${dx}px, ${dy}px)`
  }
  return (
    <div className="joystick" style={{ left: 24, bottom: 'calc(80px + env(safe-area-inset-bottom))' }}
      onTouchStart={(e) => { e.stopPropagation(); const t = e.touches[0]; origin.current = { x: t.clientX, y: t.clientY } }}
      onTouchMove={(e) => { e.stopPropagation(); const t = e.touches[0]; if (origin.current) set(t.clientX - origin.current.x, t.clientY - origin.current.y) }}
      onTouchEnd={(e) => { e.stopPropagation(); origin.current = null; set(0, 0) }}>
      <div ref={knob} className="knob" />
    </div>
  )
}
