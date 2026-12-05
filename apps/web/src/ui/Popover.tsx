import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

/**
 * A button that opens a small panel under it. Closes on a click outside, on Escape, or when the
 * content calls `close`.
 *
 * The panel is rendered into <body> and placed (fixed) from the button's rectangle: inside the top
 * bar it would be clipped by its sideways scroll, and its backdrop blur traps fixed children.
 */
export function Popover({ button, title, children, active = false, className = '', width = 288 }: {
  button: ReactNode
  title: string
  children: (close: () => void) => ReactNode
  active?: boolean
  className?: string
  width?: number
}) {
  const [open, setOpen] = useState(false)
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null)
  const btn = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (!open || !btn.current) return
    const r = btn.current.getBoundingClientRect()
    const w = Math.min(width, window.innerWidth - 16)
    // right-align with the button, kept inside the window
    setPos({ top: r.bottom + 6, left: Math.max(8, Math.min(r.right - w, window.innerWidth - w - 8)) })
  }, [open, width])
  useEffect(() => {
    if (!open) return
    const down = (e: PointerEvent) => {
      const n = e.target as Node
      if (!panel.current?.contains(n) && !btn.current?.contains(n)) setOpen(false)
    }
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    const away = () => setOpen(false)
    window.addEventListener('pointerdown', down)
    window.addEventListener('keydown', key)
    window.addEventListener('resize', away)
    return () => { window.removeEventListener('pointerdown', down); window.removeEventListener('keydown', key); window.removeEventListener('resize', away) }
  }, [open])
  return (
    <>
      <button ref={btn} className={`btn flex items-center gap-1 ${open || active ? 'btn-active' : ''} ${className}`} title={title} aria-label={title}
        aria-expanded={open} onClick={() => setOpen(!open)}>{button}</button>
      {open && pos && createPortal(
        <div ref={panel} className="fixed z-40 panel p-3 shadow-2xl max-h-[80vh] overflow-auto scroll"
          style={{ top: pos.top, left: pos.left, width: Math.min(width, window.innerWidth - 16) }}>
          {children(() => setOpen(false))}
        </div>,
        document.body,
      )}
    </>
  )
}
