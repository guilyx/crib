import { BrickWall, DoorOpen, Move3D, MousePointer2, Redo2, RotateCw, Ruler, Scaling, Square, Undo2 } from 'lucide-react'
import { useStorePick, type Tool } from '../store/useStore'
import { t, tk, useLang } from '../lib/i18n'

const TOOLS: { id: Tool; icon: React.ReactNode; title: string; plan?: boolean }[] = [
  { id: 'select', icon: <MousePointer2 size={16} />, title: tk('Sélection (V)') },
  { id: 'translate', icon: <Move3D size={16} />, title: tk('Déplacer (G)') },
  { id: 'rotate', icon: <RotateCw size={16} />, title: tk('Tourner (R)') },
  { id: 'scale', icon: <Scaling size={16} />, title: tk('Échelle (S)') },
  { id: 'measure', icon: <Ruler size={16} />, title: tk('Mesurer (M)') },
  { id: 'room', icon: <Square size={16} />, title: tk('Dessiner une pièce (P) — glissez un rectangle sur le plan'), plan: true },
  { id: 'wall', icon: <BrickWall size={16} />, title: tk('Tracer un mur (W) — cliquez deux points'), plan: true },
  { id: 'opening', icon: <DoorOpen size={16} />, title: tk('Percer une ouverture (O) — cliquez sur un mur'), plan: true },
  { id: 'stair', icon: <StairIcon />, title: tk('Escalier (E) — glissez du bas vers le haut de la volée'), plan: true },
]

function StairIcon() {
  return <svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M3 20h5v-5h5v-5h5V5h3" /></svg>
}

/** The editing tools, floating over the view (bottom centre), like a drawing app's tool tray. */
export function Toolbar() {
  useLang()
  const { mode, tool, setTool, undo, redo, history, future, panelOpen, placing } = useStorePick('mode', 'tool', 'setTool', 'undo', 'redo', 'history', 'future', 'panelOpen', 'placing')
  if (mode !== 'design' && mode !== 'plan') return null
  const btn = 'w-9 h-9 grid place-items-center rounded-lg transition-colors disabled:opacity-30'
  return (
    // on phones it sits above the mode bar; on wider screens it centres in the space the panel leaves
    <div className={`absolute z-10 inset-x-0 flex justify-center pointer-events-none bottom-[76px] sm:bottom-4 ${panelOpen ? 'max-sm:hidden sm:pl-[340px]' : ''} ${placing ? 'max-sm:hidden' : ''}`}>
      <div role="toolbar" aria-label={t('Outils')} className="pointer-events-auto flex items-center gap-0.5 p-1 rounded-xl border border-[var(--line)] bg-[rgba(23,26,33,0.92)] backdrop-blur shadow-2xl overflow-x-auto max-w-[calc(100vw-16px)]">
        {TOOLS.map((x, i) => (
          <span key={x.id} className="contents">
            {i > 0 && x.plan && !TOOLS[i - 1].plan && <span className="w-px h-6 mx-1 bg-[var(--line)]" />}
            <button title={t(x.title)} aria-label={t(x.title)} aria-pressed={tool === x.id} onClick={() => setTool(x.id)}
              className={`${btn} ${tool === x.id ? 'bg-[var(--lamp)] text-[var(--ink)]' : 'text-[var(--paper)] hover:bg-white/10'}`}>{x.icon}</button>
          </span>
        ))}
        <span className="w-px h-6 mx-1 bg-[var(--line)]" />
        <button className={`${btn} hover:bg-white/10`} onClick={undo} disabled={!history.length} title={t('Annuler (Ctrl+Z)')} aria-label={t('Annuler (Ctrl+Z)')}><Undo2 size={16} /></button>
        <button className={`${btn} hover:bg-white/10`} onClick={redo} disabled={!future.length} title={t('Rétablir (Ctrl+Y)')} aria-label={t('Rétablir (Ctrl+Y)')}><Redo2 size={16} /></button>
      </div>
    </div>
  )
}
