import { Camera, Compass, Layers, Map as MapIcon, Menu, Redo2, Ruler, Save, Undo2, Move3D, RotateCw, Scaling, MousePointer2, Sofa, Aperture, BrickWall, DoorOpen, Square, FolderOpen, Plus, Download } from 'lucide-react'
import { useState } from 'react'
import { useStore, type Mode, type Tool, useStorePick } from '../store/useStore'
// GLTFExporter and friends load when an export is actually asked for
const exporters = () => import('../lib/exporters')
import { t, useLang } from '../lib/i18n'
import { Logo } from './Logo'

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

/** Everything that leaves the app: model, plan sheet, current view, project file. */
function ExportMenu() {
  useLang()
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState('')
  const { plan, design, mode } = useStorePick('plan', 'design', 'mode')
  const name = (plan?.name ?? 'crib').replace(/[^a-z0-9-]+/gi, '-').toLowerCase()
  const run = async (label: string, fn: () => void | Promise<void>) => {
    setBusy(label)
    try { await fn() } catch (e) { useStore.setState({ error: (e as Error).message }) } finally { setBusy(''); setOpen(false) }
  }
  return (
    <div className="relative">
      <button className="btn flex items-center gap-1" onClick={() => setOpen(!open)} title={t('Exporter')}><Download size={15} /></button>
      {open && (
        <>
          <div className="fixed inset-0 z-30" onClick={() => setOpen(false)} />
          <div className="absolute right-0 top-9 z-40 panel p-1 w-56 text-xs">
            <button className="w-full text-left px-2 py-1.5 rounded hover:bg-white/5" onClick={() => void run('glb', async () => (await exporters()).exportGLB(name))}>
              {busy === 'glb' ? 'export…' : t('Modèle 3D (.glb)')}<div className="text-[10px] text-[var(--muted)]">{t('Blender, SketchUp, Twinmotion…')}</div>
            </button>
            <button className="w-full text-left px-2 py-1.5 rounded hover:bg-white/5" disabled={mode === 'plan'} onClick={() => void run('png', async () => (await exporters()).exportViewPNG(name))}>
              {t('Vue 3D (.png)')}<div className="text-[10px] text-[var(--muted)]">{t('la vue courante, pleine résolution')}</div>
            </button>
            <button className="w-full text-left px-2 py-1.5 rounded hover:bg-white/5" onClick={() => void run('svg', async () => (await exporters()).exportPlanSVG(name))}>
              {t('Plan 2D (.svg)')}<div className="text-[10px] text-[var(--muted)]">{t('vectoriel, imprimable à l’échelle')}</div>
            </button>
            <button className="w-full text-left px-2 py-1.5 rounded hover:bg-white/5" onClick={() => void run('json', async () => (await exporters()).exportProjectJSON(name, { plan, design }))}>
              {t('Projet (.json)')}<div className="text-[10px] text-[var(--muted)]">{t('plan + aménagement')}</div>
            </button>
          </div>
        </>
      )}
    </div>
  )
}

export function TopBar() {
  useLang()
  const { mode, setMode, tool, setTool, plan, levelId, setLevel, undo, redo, history, future, save, dirty, saving, togglePanel, houses, houseId, renderMode } = useStorePick('mode', 'setMode', 'tool', 'setTool', 'plan', 'levelId', 'setLevel', 'undo', 'redo', 'history', 'future', 'save', 'dirty', 'saving', 'togglePanel', 'houses', 'houseId', 'renderMode')
  return (
    <div className="absolute top-0 left-0 right-0 z-20 flex items-center gap-2 px-2 py-1.5 bg-[rgba(15,17,21,0.85)] backdrop-blur border-b border-[var(--line)] overflow-x-auto">
      <button className="btn !px-2" onClick={togglePanel} title={t('Panneau')}><Menu size={16} /></button>
      <div className="flex items-center pr-1 text-[var(--paper)] shrink-0" title="Crib"><Logo size={22} /></div>
      <button className="btn flex items-center gap-1" onClick={() => useStore.setState({ projectsOpen: true })} title={t('Projets')}>
        <FolderOpen size={15} /><span className="hidden md:inline max-w-[160px] truncate">{houses.find((h) => h.id === houseId)?.name ?? 'Projets'}</span>
      </button>
      <div className="flex gap-1">
        {MODES.map((m) => (
          <button key={m.id} className={`btn flex items-center gap-1 ${mode === m.id ? 'btn-active' : ''}`} onClick={() => setMode(m.id)}>{m.icon}<span className="hidden sm:inline">{t(m.label)}</span></button>
        ))}
      </div>
      {plan && (
        <div className="flex gap-1 items-center pl-2 border-l border-[var(--line)]">
          <Layers size={14} className="text-[var(--muted)]" />
          {plan.levels.map((l) => (
            <button key={l.id} className={`btn !px-2 ${levelId === l.id ? 'btn-active' : ''}`} onClick={() => setLevel(l.id)}>{l.name.replace('Rez-de-chaussée', 'RDC')}</button>
          ))}
          {(mode === 'plan' || mode === 'design') && (
            <button className="btn !px-1.5" title={t('Ajouter un niveau')} onClick={() => useStore.getState().addLevel()}><Plus size={14} /></button>
          )}
        </div>
      )}
      {(mode === 'design' || mode === 'plan') && (
        <div className="flex gap-1 pl-2 border-l border-[var(--line)]">
          {TOOLS.map((tool_) => <button key={tool_.id} title={t(tool_.title)} className={`btn !px-2 ${tool === tool_.id ? 'btn-active' : ''}`} onClick={() => setTool(tool_.id)}>{tool_.icon}</button>)}
          <button className="btn !px-2" onClick={undo} disabled={!history.length} title="Annuler (Ctrl+Z)"><Undo2 size={15} /></button>
          <button className="btn !px-2" onClick={redo} disabled={!future.length} title="Rétablir (Ctrl+Y)"><Redo2 size={15} /></button>
        </div>
      )}
      <div className="ml-auto flex items-center gap-2">
        <ExportMenu />
        <button className={`btn flex items-center gap-1 ${renderMode ? 'btn-primary' : ''}`}
          onClick={() => useStore.setState({ renderMode: !renderMode })}
          title={t('Rendu photoréaliste de la vue courante (path tracing)')}>
          <Aperture size={15} /><span className="hidden lg:inline">{t('Rendu')}</span>
        </button>
        <span className="text-xs text-[var(--muted)] hidden md:inline">{t(saving ? 'enregistrement…' : dirty ? 'modifié' : 'enregistré')}</span>
        <button className={`btn !px-2 ${dirty ? 'btn-primary' : ''}`} onClick={() => void save()} title={t('Enregistrer')}><Save size={15} /></button>
      </div>
    </div>
  )
}
