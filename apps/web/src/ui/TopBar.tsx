import { Camera, Compass, Layers, Map as MapIcon, Menu, Redo2, Ruler, Save, Undo2, Move3D, RotateCw, Scaling, MousePointer2, Sofa, Aperture, BrickWall, DoorOpen, Square, FolderOpen, Plus } from 'lucide-react'
import { useStore, type Mode, type Tool } from '../store/useStore'

const MODES: { id: Mode; label: string; icon: React.ReactNode }[] = [
  { id: 'tour', label: 'Visite', icon: <Compass size={16} /> },
  { id: 'design', label: 'Design', icon: <Sofa size={16} /> },
  { id: 'plan', label: 'Plan', icon: <MapIcon size={16} /> },
  { id: 'capture', label: 'Capture', icon: <Camera size={16} /> },
]
const TOOLS: { id: Tool; icon: React.ReactNode; title: string }[] = [
  { id: 'select', icon: <MousePointer2 size={15} />, title: 'Sélection (V)' },
  { id: 'translate', icon: <Move3D size={15} />, title: 'Déplacer (G)' },
  { id: 'rotate', icon: <RotateCw size={15} />, title: 'Tourner (R)' },
  { id: 'scale', icon: <Scaling size={15} />, title: 'Échelle (S)' },
  { id: 'measure', icon: <Ruler size={15} />, title: 'Mesurer (M)' },
  { id: 'room', icon: <Square size={15} />, title: 'Dessiner une pièce (P) — glissez un rectangle sur le plan' },
  { id: 'wall', icon: <BrickWall size={15} />, title: 'Tracer un mur (W) — cliquez deux points' },
  { id: 'opening', icon: <DoorOpen size={15} />, title: 'Percer une ouverture (O) — cliquez sur un mur' },
]

export function TopBar() {
  const { mode, setMode, tool, setTool, plan, levelId, setLevel, undo, redo, history, future, save, dirty, saving, togglePanel, houses, houseId, renderMode } = useStore()
  return (
    <div className="absolute top-0 left-0 right-0 z-20 flex items-center gap-2 px-2 py-1.5 bg-[rgba(15,17,21,0.85)] backdrop-blur border-b border-[var(--line)] overflow-x-auto">
      <button className="btn !px-2" onClick={togglePanel} title="Panneau"><Menu size={16} /></button>
      <div className="flex items-center gap-1 font-bold tracking-wide text-[var(--accent)] pr-1">CRIB</div>
      <button className="btn flex items-center gap-1" onClick={() => useStore.setState({ projectsOpen: true })} title="Projets">
        <FolderOpen size={15} /><span className="hidden md:inline max-w-[160px] truncate">{houses.find((h) => h.id === houseId)?.name ?? 'Projets'}</span>
      </button>
      <div className="flex gap-1">
        {MODES.map((m) => (
          <button key={m.id} className={`btn flex items-center gap-1 ${mode === m.id ? 'btn-active' : ''}`} onClick={() => setMode(m.id)}>{m.icon}<span className="hidden sm:inline">{m.label}</span></button>
        ))}
      </div>
      {plan && (
        <div className="flex gap-1 items-center pl-2 border-l border-[var(--line)]">
          <Layers size={14} className="text-[var(--muted)]" />
          {plan.levels.map((l) => (
            <button key={l.id} className={`btn !px-2 ${levelId === l.id ? 'btn-active' : ''}`} onClick={() => setLevel(l.id)}>{l.name.replace('Rez-de-chaussée', 'RDC')}</button>
          ))}
          {(mode === 'plan' || mode === 'design') && (
            <button className="btn !px-1.5" title="Ajouter un niveau" onClick={() => useStore.getState().addLevel()}><Plus size={14} /></button>
          )}
        </div>
      )}
      {(mode === 'design' || mode === 'plan') && (
        <div className="flex gap-1 pl-2 border-l border-[var(--line)]">
          {TOOLS.map((t) => <button key={t.id} title={t.title} className={`btn !px-2 ${tool === t.id ? 'btn-active' : ''}`} onClick={() => setTool(t.id)}>{t.icon}</button>)}
          <button className="btn !px-2" onClick={undo} disabled={!history.length} title="Annuler (Ctrl+Z)"><Undo2 size={15} /></button>
          <button className="btn !px-2" onClick={redo} disabled={!future.length} title="Rétablir (Ctrl+Y)"><Redo2 size={15} /></button>
        </div>
      )}
      <div className="ml-auto flex items-center gap-2">
        <button className={`btn flex items-center gap-1 ${renderMode ? 'btn-primary' : ''}`}
          onClick={() => useStore.setState({ renderMode: !renderMode })}
          title="Rendu photoréaliste de la vue courante (path tracing)">
          <Aperture size={15} /><span className="hidden lg:inline">Rendu</span>
        </button>
        <span className="text-xs text-[var(--muted)] hidden md:inline">{saving ? 'enregistrement…' : dirty ? 'modifié' : 'enregistré'}</span>
        <button className={`btn !px-2 ${dirty ? 'btn-primary' : ''}`} onClick={() => void save()} title="Enregistrer"><Save size={15} /></button>
      </div>
    </div>
  )
}
