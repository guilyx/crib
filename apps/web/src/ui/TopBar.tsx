import { Layers, Menu, Save, Aperture, FolderOpen, Plus, Download, Users, Sparkles, Palette } from 'lucide-react'
import { useState } from 'react'
import { useStore, useStorePick } from '../store/useStore'
// GLTFExporter and friends load when an export is actually asked for
const exporters = () => import('../lib/exporters')
import { t, tk, useLang } from '../lib/i18n'
import { Logo } from './Logo'
import { MODES } from './ModeBar'
import { ViewMenu } from './ViewMenu'
import { SunMenu } from './SunMenu'
import { SettingsMenu } from './SettingsMenu'
import { Popover } from './Popover'
import { PhoneMenu } from './PhoneLink'
import { backendKind } from '../lib/api'

/** Everything that leaves the app: model, plan sheet, current view, project file. */
function ExportMenu() {
  useLang()
  const [busy, setBusy] = useState('')
  const { plan, design, mode, levelId } = useStorePick('plan', 'design', 'mode', 'levelId')
  const name = (plan?.name ?? 'crib').replace(/[^a-z0-9-]+/gi, '-').toLowerCase()
  const item = (id: string, label: string, sub: string, fn: () => void | Promise<void>, close: () => void, disabled = false) => (
    <button className="w-full text-left px-2 py-1.5 rounded hover:bg-white/5 disabled:opacity-40" disabled={disabled || !!busy}
      onClick={async () => {
        setBusy(id)
        try { await fn() } catch (e) { useStore.setState({ error: (e as Error).message }) } finally { setBusy(''); close() }
      }}>
      {busy === id ? t('export…') : t(label)}<div className="text-[10px] text-[var(--muted)]">{t(sub)}</div>
    </button>
  )
  return (
    <Popover title={t('Exporter')} width={240} button={<Download size={15} />}>
      {(close) => (
        <div className="text-xs -m-2">
          {item('sheet', tk('Fiche projet (PDF)'), tk('plans, vue 3D, meubles et budget, à imprimer'), async () => { if (plan) await (await exporters()).printSheet(plan, design) }, close)}
          {item('svg', tk('Plan 2D (.svg)'), tk('le niveau affiché, à l’échelle 1:50'), async () => { if (plan && levelId) (await exporters()).exportPlanSVG(name, plan, design, levelId) }, close)}
          {item('dxf', tk('Plan DAO (.dxf)'), 'AutoCAD, LibreCAD, DraftSight…', async () => { if (plan) (await exporters()).exportDXF(name, plan, design) }, close)}
          {item('ifc', tk('Maquette BIM (.ifc)'), 'Revit, Archicad, Bonsai…', async () => { if (plan) (await exporters()).exportIFC(name, plan, design) }, close)}
          {item('glb', tk('Modèle 3D (.glb)'), 'Blender, SketchUp, Twinmotion…', async () => (await exporters()).exportGLB(name), close, mode === 'plan')}
          {item('usdz', tk('Réalité augmentée (.usdz)'), tk('iPhone et iPad : la maison en taille réelle chez vous'), async () => (await exporters()).exportUSDZ(name), close, mode === 'plan')}
          {item('png', tk('Vue 3D (.png)'), tk('la vue courante, pleine résolution'), async () => (await exporters()).exportViewPNG(name), close, mode === 'plan')}
          {item('csv', tk('Liste des meubles (.csv)'), tk('pièce par pièce, avec quantités et dimensions'), async () => { if (plan) (await exporters()).exportFurnitureCSV(name, plan, design) }, close, !design.items.length)}
          {item('json', tk('Projet (.json)'), tk('plan + aménagement'), async () => (await exporters()).exportProjectJSON(name, { plan, design }), close)}
          {mode === 'plan' && <div className="px-2 pt-1 text-[10px] text-[var(--muted)]">{t('Les exports 3D se font depuis Visite ou Design.')}</div>}
        </div>
      )}
    </Popover>
  )
}

export function TopBar() {
  useLang()
  const { mode, setMode, plan, levelId, setLevel, save, dirty, saving, togglePanel, houses, houseId, renderMode, peers, restyleOpen } = useStorePick('mode', 'setMode', 'plan', 'levelId', 'setLevel', 'save', 'dirty', 'saving', 'togglePanel', 'houses', 'houseId', 'renderMode', 'peers', 'restyleOpen')
  return (
    <div className="absolute top-0 left-0 right-0 z-20 flex items-center gap-2 px-2 py-1.5 bg-[rgba(15,17,21,0.85)] backdrop-blur border-b border-[var(--line)] overflow-x-auto [&>*]:shrink-0">
      <button className="btn !px-2" onClick={togglePanel} title={t('Panneau')}><Menu size={16} /></button>
      <div className="flex items-center pr-1 text-[var(--paper)] shrink-0" title="Crib"><Logo size={22} /></div>
      <button className="btn flex items-center gap-1" onClick={() => useStore.setState({ projectsOpen: true })} title={t('Projets')}>
        <FolderOpen size={15} /><span className="hidden md:inline max-w-[160px] truncate">{houses.find((h) => h.id === houseId)?.name ?? t('Projets')}</span>
      </button>
      {/* on phones the modes move to the bottom bar */}
      <div className="hidden sm:flex gap-1">
        {MODES.map((m) => (
          <button key={m.id} className={`btn flex items-center gap-1 ${mode === m.id ? 'btn-active' : ''}`} onClick={() => setMode(m.id)} title={`${t(m.label)} (${MODES.indexOf(m) + 1})`}>{m.icon(16)}<span className="hidden lg:inline">{t(m.label)}</span></button>
        ))}
      </div>
      {plan && (
        <div className="flex gap-1 items-center pl-2 border-l border-[var(--line)]">
          <Layers size={14} className="text-[var(--muted)]" />
          {plan.levels.map((l) => (
            <button key={l.id} className={`btn !px-2 whitespace-nowrap max-w-[150px] truncate ${levelId === l.id ? 'btn-active' : ''}`} onClick={() => setLevel(l.id)} title={l.name}>{l.name}</button>
          ))}
          {(mode === 'plan' || mode === 'design') && (
            <button className="btn !px-1.5" title={t('Ajouter un niveau')} onClick={() => useStore.getState().addLevel()}><Plus size={14} /></button>
          )}
        </div>
      )}
      <div className="ml-auto flex items-center gap-2">
        {mode !== 'plan' && mode !== 'capture' && <><SunMenu /><ViewMenu /></>}
        <PhoneMenu />
        <ExportMenu />
        <button className="btn !px-2" onClick={() => useStore.setState({ assistantOpen: true })} title={t('Assistant : dites ce que vous voulez (/ ou Ctrl+K)')}><Sparkles size={15} /></button>
        {mode !== 'plan' && mode !== 'capture' && (
          <button className={`btn !px-2 ${restyleOpen ? 'btn-active' : ''}`} onClick={() => useStore.setState({ restyleOpen: !restyleOpen })} title={t('Restyler la vue avec l’IA, murs et fenêtres en place')}><Palette size={15} /></button>
        )}
        <button className={`btn flex items-center gap-1 ${renderMode ? 'btn-primary' : ''}`}
          onClick={() => useStore.setState({ renderMode: !renderMode })}
          title={t('Rendu photoréaliste de la vue courante (path tracing)')}>
          <Aperture size={15} /><span className="hidden lg:inline">{t('Rendu')}</span>
        </button>
        {peers > 0 && <span className="text-xs text-[var(--accent-2)] flex items-center gap-1" title={t('{n} autre(s) personne(s) sur ce projet : vos modifications apparaissent chez elles en direct', { n: peers })}><Users size={14} />{peers}</span>}
        <span className="text-xs text-[var(--muted)] hidden md:flex items-center gap-1.5" aria-live="polite"
          title={backendKind() === 'browser' ? t('Les projets restent dans ce navigateur. Exportez-les en .json pour les sauvegarder ou les ouvrir ailleurs.') : undefined}>
          <span className={`w-1.5 h-1.5 rounded-full ${saving ? 'bg-[var(--blueprint)] animate-pulse' : dirty ? 'bg-[var(--lamp)]' : 'bg-[var(--ok)]'}`} />
          {saving ? t('enregistrement…') : dirty ? t('modifié') : t('enregistré')}
        </span>
        <button className={`btn !px-2 ${dirty ? 'btn-primary' : ''}`} onClick={() => void save()} title={t('Enregistrer (Ctrl+S)')}><Save size={15} /></button>
        <SettingsMenu />
      </div>
    </div>
  )
}
