import { Camera, Compass, Map as MapIcon, Sofa } from 'lucide-react'
import { useStorePick, type Mode } from '../store/useStore'
import { t, tk, useLang } from '../lib/i18n'

export const MODES: { id: Mode; label: string; icon: (size: number) => React.ReactNode }[] = [
  { id: 'tour', label: tk('Visite'), icon: (s) => <Compass size={s} /> },
  { id: 'design', label: tk('Design'), icon: (s) => <Sofa size={s} /> },
  { id: 'plan', label: tk('Plan'), icon: (s) => <MapIcon size={s} /> },
  { id: 'capture', label: tk('Capture'), icon: (s) => <Camera size={s} /> },
]

/** On a phone the modes live at the bottom, under the thumb, like any app's tab bar. */
export function ModeBar() {
  useLang()
  const { mode, setMode, panelOpen } = useStorePick('mode', 'setMode', 'panelOpen')
  if (panelOpen) return null // the panel is a bottom sheet on phones; it has the room
  return (
    <nav className="sm:hidden absolute z-20 bottom-0 inset-x-0 flex bg-[rgba(15,17,21,0.92)] backdrop-blur border-t border-[var(--line)] pb-[env(safe-area-inset-bottom)]">
      {MODES.map((m) => (
        <button key={m.id} onClick={() => setMode(m.id)}
          className={`flex-1 flex flex-col items-center gap-0.5 py-2 text-[11px] ${mode === m.id ? 'text-[var(--accent)]' : 'text-[var(--muted)]'}`}>
          {m.icon(20)}{t(m.label)}
        </button>
      ))}
    </nav>
  )
}
