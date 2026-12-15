import { useMemo, useState, lazy, Suspense } from 'react'
import { Box, BrickWall, DoorOpen, Image as ImageIcon, Layers, LayoutGrid, Settings2, Sparkles, Trash2, Upload, Wand2, X } from 'lucide-react'
import { useStore, centroid, selectedItems, type PanelTab, useStorePick } from '../store/useStore'
import { BulbEditor, GroupInspector, ItemInspector, StairInspector, Tucked } from './Inspect'
import { CATALOG, CATALOG_LIST, CATEGORIES, DRAG_TYPE } from '../lib/catalog'
import { api, dataUrl } from '../lib/api'
import { polyArea } from '../lib/geometry'
import type { FloorMaterialId, HousePlan, OpeningType, Room } from '../lib/types'
import { effectiveLevel } from '../lib/structure'
import { t, tk, useLang } from '../lib/i18n'
import { TopViewIcon } from './TopView'
import { FLOOR_LABELS, FLOOR_SWATCH, ROOM_LABELS, ROOM_STYLES, styleFor, type RoomStyle } from '../lib/styles'

// the capture / reconstruction screen is its own chunk: most sessions never open it
const Capture = lazy(() => import('./Capture').then((m) => ({ default: m.Capture })))

const TABS: { id: PanelTab; icon: React.ReactNode; label: string }[] = [
  { id: 'rooms', icon: <LayoutGrid size={16} />, label: tk('Pièces') },
  { id: 'catalog', icon: <Box size={16} />, label: tk('Meubles') },
  { id: 'inspector', icon: <Settings2 size={16} />, label: tk('Sélection') },
  { id: 'scenes', icon: <Sparkles size={16} />, label: tk('Splats') },
  { id: 'photos', icon: <ImageIcon size={16} />, label: tk('Photos') },
]

export function SidePanel() {
  useLang()
  const { panelTab, setPanel, panelOpen, togglePanel, mode } = useStorePick('panelTab', 'setPanel', 'panelOpen', 'togglePanel', 'mode')
  if (!panelOpen) return null
  return (
    <div className="absolute z-20 left-0 bottom-0 w-full max-h-[55vh] sm:max-h-none sm:top-[46px] sm:w-[340px] panel !rounded-none sm:!rounded-r-xl flex flex-col bg-[var(--panel)]">
      <div className="flex items-center border-b border-[var(--line)]">
        {mode === 'capture' ? <div className="px-3 py-2 text-sm font-semibold">{t('Capture & reconstruction')}</div> : TABS.map((tab) => (
          <button key={tab.id} className={`flex-1 min-w-0 flex flex-col items-center gap-0.5 pt-2 pb-1.5 text-[10.5px] border-b-2 transition-colors ${panelTab === tab.id ? 'border-[var(--accent)] text-[var(--accent)]' : 'border-transparent text-[var(--muted)] hover:text-[var(--text)]'}`} onClick={() => setPanel(tab.id)}>{tab.icon}<span className="truncate max-w-full">{t(tab.label)}</span></button>
        ))}
        <button className="px-2 py-2 text-[var(--muted)] ml-auto hover:text-[var(--text)]" onClick={togglePanel} title={t('Fermer')} aria-label={t('Fermer')}><X size={16} /></button>
      </div>
      <div className="scroll flex-1 p-3 text-sm">
        {mode === 'capture' ? <Suspense fallback={null}><Capture /></Suspense> : (
          <>
            {panelTab === 'rooms' && <Rooms />}
            {panelTab === 'catalog' && <Catalog />}
            {panelTab === 'inspector' && <Inspector />}
            {panelTab === 'scenes' && <Scenes />}
            {panelTab === 'photos' && <Photos />}
          </>
        )}
      </div>
    </div>
  )
}

/** Name a level, set its ceiling height and slab, or remove it. */
function LevelSettings() {
  const { plan, levelId, updateLevel, removeLevel, addLevel } = useStorePick('plan', 'levelId', 'updateLevel', 'removeLevel', 'addLevel')
  const level = plan?.levels.find((l) => l.id === levelId)
  const [open, setOpen] = useState(false)
  if (!plan || !level) return null
  return (
    <div className="border-t border-[var(--line)] pt-2">
      <button className="label flex items-center gap-1 w-full" onClick={() => setOpen(!open)}>
        <Layers size={12} />{t('Niveau')} — {level.name}
        <span className="ml-auto text-[var(--muted)]">{open ? '▾' : '▸'}</span>
      </button>
      {open && (
        <div className="space-y-1 pt-1">
          <input className="input text-xs" value={level.name} onChange={(e) => updateLevel(level.id, { name: e.target.value })} />
          <div className="grid grid-cols-2 gap-1">
            <label className="flex items-center gap-1 text-xs"><span className="label">{t('Hauteur')}</span>
              <input className="input !py-0.5" type="number" step={0.05} min={1.8} max={6} value={level.height}
                onChange={(e) => updateLevel(level.id, { height: +e.target.value })} /></label>
            <label className="flex items-center gap-1 text-xs"><span className="label">{t('Dalle')}</span>
              <input className="input !py-0.5" type="number" step={0.02} min={0} max={1} value={level.slab}
                onChange={(e) => updateLevel(level.id, { slab: +e.target.value })} /></label>
          </div>
          <div className="text-[11px] text-[var(--muted)]">{t('Altitude {z} m — les niveaux s’empilent automatiquement.', { z: level.elevation.toFixed(2) })}</div>
          <div className="flex gap-1">
            <button className="btn flex-1 text-xs" onClick={() => addLevel()}>{t('+ Ajouter un niveau')}</button>
            <button className="btn text-xs !border-red-900 text-red-300" disabled={plan.levels.length < 2}
              onClick={() => removeLevel(level.id)}>{t('Supprimer')}</button>
          </div>
        </div>
      )}
    </div>
  )
}

/** Room names read off the drawing by a local vision model (Ollama): each room gets the name written
 *  in it, and the type that goes with it, in one undo step. */
function ReadNames({ drawing }: { drawing: HousePlan['drawings'][number] }) {
  const { plan, levelId, houseId } = useStorePick('plan', 'levelId', 'houseId')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const rooms = plan?.levels.find((l) => l.id === levelId)?.rooms ?? []
  const tr = drawing.transform
  if (!rooms.length || !tr || !houseId) return null
  const read = async () => {
    setBusy(true)
    setNote(t('lecture des noms…'))
    try {
      const { readLabels } = await import('../lib/labels')
      const img = new Image()
      img.src = dataUrl(houseId, drawing.file)
      await img.decode()
      const got = await readLabels(img, tr, rooms, (d, n) => setNote(t('lecture des noms… {d}/{n}', { d, n })))
      const st = useStore.getState()
      st.batch(() => { for (const [id, r] of Object.entries(got)) st.updateRoomPlan(id, r) })
      setNote(t('{n} nom(s) lu(s) sur {total} pièces.', { n: Object.keys(got).length, total: rooms.length }))
    } catch (e) { setNote((e as Error).message) } finally { setBusy(false) }
  }
  return (
    <>
      <button className="btn w-full text-xs flex items-center justify-center gap-1" disabled={busy} onClick={() => void read()}
        title={t('Une IA locale (Ollama, modèle vision) lit le nom écrit dans chaque pièce')}>
        <Sparkles size={13} />{t('Lire les noms des pièces (IA locale)')}
      </button>
      {note && <div className="text-[11px] text-[var(--muted)]">{note}</div>}
    </>
  )
}

/**
 * Trace an existing floor plan: drop in the estate-agent PDF export or a photo of the architect's
 * drawing, tell the app how long one known wall is, and draw the building straight over it.
 */
function Backdrop() {
  const { plan, houseId, backdropId, calibrate, setDrawing, applyCalibration, setTool, tool, generating, generateFromDrawing } = useStorePick('plan', 'houseId', 'backdropId', 'calibrate', 'setDrawing', 'applyCalibration', 'setTool', 'tool', 'generating', 'generateFromDrawing')
  const [busy, setBusy] = useState(false)
  const [len, setLen] = useState('')
  const [note, setNote] = useState('')
  const drawings = plan?.drawings ?? []
  const cur = drawings.find((d) => d.id === backdropId)
  if (!houseId) return null

  const upload = async (files: FileList | null) => {
    if (!files?.length) return
    setBusy(true)
    try {
      const r = await api.uploadDrawings(houseId, Array.from(files))
      const st = useStore.getState()
      await st.loadHouse(houseId) // the plan now carries the new drawing
      const first = r.saved[0]
      if (first) {
        useStore.setState({ backdropId: first.id, mode: 'plan' })
        // start at a plausible house size (about 12 m across) so it lands on screen; the user then
        // calibrates it against a known length
        const size = await new Promise<[number, number]>((res) => {
          const img = new Image()
          img.onload = () => res([img.naturalWidth || 1000, img.naturalHeight || 700])
          img.onerror = () => res([1000, 700])
          img.src = dataUrl(houseId, first.file)
        })
        useStore.getState().setDrawing(first.id, { x: 0, y: 0, scale: 12 / size[0], rotation: 0, opacity: 0.55 })
        // the scale is a guess until two points and a known length fix it: ask for them straight away
        useStore.setState({ tool: 'calibrate', calibrate: { a: null, b: null } })
      }
    } finally { setBusy(false) }
  }

  return (
    <div className="space-y-1 border-t border-[var(--line)] pt-2">
      <div className="label">{t('Plan de référence')}</div>
      <label className="btn w-full text-xs flex items-center justify-center gap-1 cursor-pointer">
        <Upload size={13} />{busy ? t('envoi…') : t('Importer une image de plan')}
        <input type="file" accept="image/*" multiple className="hidden" onChange={(e) => void upload(e.target.files)} />
      </label>
      {drawings.length > 0 && (
        <select className="input text-xs" value={backdropId ?? ''} onChange={(e) => useStore.setState({ backdropId: e.target.value || null })}>
          <option value="">{t('— aucun —')}</option>
          {drawings.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
        </select>
      )}
      {cur && (
        <div className="space-y-1 pt-1">
          <label className="flex items-center gap-2 text-xs"><span className="label w-16">{t('Opacité')}</span>
            <input type="range" min={0.1} max={1} step={0.05} value={cur.transform?.opacity ?? 0.6} className="flex-1"
              onChange={(e) => setDrawing(cur.id, { opacity: +e.target.value })} /></label>
          <label className="flex items-center gap-2 text-xs"><span className="label w-16">{t('Rotation')}</span>
            <input type="range" min={-180} max={180} step={0.5} value={cur.transform?.rotation ?? 0} className="flex-1"
              onChange={(e) => setDrawing(cur.id, { rotation: +e.target.value })} /></label>
          <button className="btn btn-primary w-full text-xs flex items-center justify-center gap-1"
            disabled={generating || !cur.transform}
            title={t('Détecte murs, pièces et ouvertures sur le plan importé')}
            onClick={async () => { const msg = await generateFromDrawing(); setNote(msg) }}>
            <Wand2 size={13} />{generating ? t('lecture du plan…') : t('Générer le plan (murs, pièces, ouvertures)')}
          </button>
          {note && <div className="text-[11px] text-[var(--muted)]">{note}</div>}
          <ReadNames drawing={cur} />
          <div className="grid grid-cols-2 gap-1">
            <button className={`btn text-xs ${tool === 'calibrate' ? 'btn-active' : ''}`}
              onClick={() => { setTool('calibrate'); useStore.setState({ calibrate: { a: null, b: null }, mode: 'plan' }) }}>
              {t('Calibrer l’échelle')}
            </button>
            <button className="btn text-xs" onClick={() => setDrawing(cur.id, { hidden: !cur.hidden })}>{cur.hidden ? t('Afficher') : t('Masquer')}</button>
          </div>
          {tool === 'calibrate' && (
            <div className="text-[11px] bg-sky-950/50 border border-sky-900 rounded p-2 space-y-1">
              {!calibrate.a && t('Cliquez le premier point d’une longueur connue sur le plan.')}
              {calibrate.a && !calibrate.b && t('Cliquez le second point.')}
              {calibrate.a && calibrate.b && (
                <div className="flex items-center gap-1">
                  <span>{t('Distance réelle')}</span>
                  <input className="input !py-0.5 !w-20" autoFocus value={len} placeholder="m" onChange={(e) => setLen(e.target.value)}
                    onKeyDown={(e) => { if (e.key === 'Enter') { applyCalibration(parseFloat(len.replace(',', '.'))); setLen('') } }} />
                  <button className="btn !py-0.5 text-xs" onClick={() => { applyCalibration(parseFloat(len.replace(',', '.'))); setLen('') }}>OK</button>
                </div>
              )}
            </div>
          )}
          <div className="text-[11px] text-[var(--muted)]">{t('Dessinez ensuite les pièces par-dessus (outil Pièce) — le plan reste en fond.')}</div>
        </div>
      )}
    </div>
  )
}

function Rooms() {
  const { plan, levelId, design, setRoom, setRooms, teleport, hoverRoomId, setHoverRoom, mode } = useStorePick('plan', 'levelId', 'design', 'setRoom', 'setRooms', 'teleport', 'hoverRoomId', 'setHoverRoom', 'mode')
  const level = plan?.levels.find((l) => l.id === levelId)
  const [open, setOpen] = useState<string | null>(null)
  if (!plan || !level) return null
  return (
    <div className="space-y-3">
      {/* tracing a drawing is plan work; a project with no rooms yet is about to be traced */}
      {(mode === 'plan' || plan.levels.every((l) => !l.rooms.length)) && <Backdrop />}
      <LevelSettings />
      <div className="label">{t('{level} — {n} pièces · {area} m²', { level: level.name, n: level.rooms.length, area: level.rooms.filter((r) => r.type !== 'outdoor').reduce((a, r) => a + polyArea(r.polygon), 0).toFixed(0) })}</div>
      {level.rooms.length > 0 && (
        <div className="space-y-1">
          <div className="text-[11px] text-[var(--muted)]">{t('Un style pour tout le niveau (salles d’eau carrelées) :')}</div>
          <StylePicker onPick={(st) => setRooms(Object.fromEntries(level.rooms.flatMap((r) => { const o = styleFor(st, r.type); return o ? [[r.id, o]] : [] })))} />
        </div>
      )}
      {level.rooms.length > 0 && <Furnish key={level.id + plan.id} />}
      {level.rooms.length === 0 && <div className="text-xs text-[var(--muted)]">{t('Aucune pièce sur ce niveau. Outil Pièce (P) dans le plan : glissez un rectangle.')}</div>}
      {level.rooms.map((r) => {
        const o = design.rooms[r.id] ?? {}
        const eff = { ...r, ...o }
        const c = centroid(r.polygon)
        const isOpen = open === r.id
        return (
          <div key={r.id} className={`rounded-lg border ${hoverRoomId === r.id ? 'border-[var(--accent)]' : 'border-[var(--line)]'} bg-[var(--panel-2)]`} onMouseEnter={() => setHoverRoom(r.id)} onMouseLeave={() => setHoverRoom(null)}>
            <div className="flex items-center gap-2 px-2 py-1.5 cursor-pointer" onClick={() => setOpen(isOpen ? null : r.id)}>
              <span className="w-3 h-3 rounded-sm border border-black/30" style={{ background: eff.wallColor }} />
              <span className="font-medium flex-1">{eff.name}</span>
              <span className="text-xs text-[var(--muted)]">{polyArea(r.polygon).toFixed(1)} m²</span>
              <button className="btn !px-2 !py-0.5 text-xs" onClick={(e) => { e.stopPropagation(); teleport(level.id, [c[0], level.elevation + 1.62, c[1]], Math.PI) }}>{t('Visiter')}</button>
            </div>
            {isOpen && (
              <div className="px-2 pb-2 space-y-2">
                <div className="flex items-center gap-2"><span className="label w-16">{t('Nom')}</span><input className="input" value={eff.name} onChange={(e) => setRoom(r.id, { name: e.target.value })} /></div>
                <StylePicker onPick={(st) => setRoom(r.id, styleFor(st, r.type) ?? { floor: st.floor, wallColor: st.wall })} />
                <div className="flex items-center gap-2"><span className="label w-16">{t('Murs')}</span><input type="color" value={eff.wallColor} onChange={(e) => setRoom(r.id, { wallColor: e.target.value })} className="h-7 w-10 bg-transparent" />
                  <div className="flex gap-1 flex-wrap">{['#f4f1ea', '#e8e4dc', '#f3e6e6', '#dfe8ee', '#e3ecdc', '#f2e8d5', '#d6cfc4', '#b8c4d0', '#9aa89a', '#3a3f4a'].map((c) => <button key={c} className="w-5 h-5 rounded border border-black/30" style={{ background: c }} onClick={() => setRoom(r.id, { wallColor: c })} />)}</div>
                </div>
                <div className="flex items-center gap-2"><span className="label w-16">{t('Sol')}</span>
                  <select className="input" value={eff.floor} onChange={(e) => setRoom(r.id, { floor: e.target.value as FloorMaterialId })}>
                    {Object.entries(FLOOR_LABELS).map(([k, v]) => <option key={k} value={k}>{t(v)}</option>)}
                  </select>
                </div>
                <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={eff.ceiling} onChange={(e) => setRoom(r.id, { ceiling: e.target.checked })} />{t('Plafond')}</label>
                {(plan.photos[r.id]?.length ?? 0) > 0 && <div className="grid grid-cols-4 gap-1">{plan.photos[r.id].slice(0, 8).map((p) => <a key={p} href={dataUrl(plan.id, p)} target="_blank" rel="noreferrer"><img src={dataUrl(plan.id, p)} className="w-full aspect-square object-cover rounded" loading="lazy" /></a>)}</div>}
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}

/** The six looks as swatches: wall colour over floor colour. */
function StylePicker({ onPick }: { onPick: (style: RoomStyle) => void }) {
  return (
    <div className="grid grid-cols-6 gap-1">
      {ROOM_STYLES.map((st) => (
        <button key={st.id} className="group flex flex-col items-center gap-0.5" title={t(st.name)} onClick={() => onPick(st)}>
          <span className="w-full h-7 rounded-md overflow-hidden border border-[var(--line)] group-hover:border-[var(--accent)] flex flex-col">
            <span className="flex-[3]" style={{ background: st.wall }} /><span className="flex-[2]" style={{ background: FLOOR_SWATCH[st.floor] }} />
          </span>
          <span className="text-[9.5px] text-[var(--muted)] group-hover:text-[var(--text)] truncate max-w-full">{t(st.name)}</span>
        </button>
      ))}
    </div>
  )
}

// the furniture list and its costing load with the furniture tab, not with the app
const Budget = lazy(() => import('./Budget'))
const MINE = 'Mes modèles' as const

function Catalog() {
  const { placing, set, setMode, mode, design } = useStorePick('placing', 'set', 'setMode', 'mode', 'design')
  const [cat, setCat] = useState<string>(CATEGORIES[0])
  const [q, setQ] = useState('')
  const models = design.models
  // the user's own models first, then the catalogue; search matches the name in either language
  const all = useMemo(() => [...Object.keys(models ?? {}).map((id) => CATALOG[`model:${id}`]).filter(Boolean), ...CATALOG_LIST], [models])
  const list = useMemo(() => all.filter((e) => (q ? `${e.name} ${t(e.name)}`.toLowerCase().includes(q.toLowerCase()) : e.category === cat)), [all, cat, q])
  return (
    <div className="space-y-2">
      <Suspense fallback={null}><Budget /></Suspense>
      <input className="input" placeholder={t('Rechercher…')} value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="flex flex-wrap gap-1">{[...CATEGORIES, MINE].map((c) => <button key={c} className={`btn !px-2 !py-0.5 text-xs ${cat === c && !q ? 'btn-active' : ''}`} onClick={() => { setCat(c); setQ('') }}>{t(c)}</button>)}</div>
      {cat === MINE && !q && <ImportModel />}
      {placing && <div className="text-xs text-[var(--accent)]">{t('Cliquez sur un sol pour poser « {name} » (Maj = plusieurs).', { name: t(CATALOG[placing].name) })} <button className="underline" onClick={() => set({ placing: null })}>{t('annuler')}</button></div>}
      {!q && list.length === 0 && cat !== MINE && <div className="text-xs text-[var(--muted)]">{t('Rien dans cette catégorie.')}</div>}
      {q && list.length === 0 && <div className="text-xs text-[var(--muted)]">{t('Aucun meuble ne correspond à « {q} ».', { q })}</div>}
      <div className="grid grid-cols-2 gap-2">
        {list.map((e) => (
          <div key={e.id} className="relative">
            <button className={`w-full h-full text-left rounded-lg border p-2 bg-[var(--panel-2)] hover:border-[var(--accent)] flex items-center gap-2 ${placing === e.id ? 'border-[var(--accent)]' : 'border-[var(--line)]'}`}
              onClick={() => { set({ placing: e.id }); if (mode === 'tour') setMode('design') }}
              // or drag it straight onto the plan or the 3D view
              draggable onDragStart={(ev) => { ev.dataTransfer.setData(DRAG_TYPE, e.id); ev.dataTransfer.effectAllowed = 'copy'; if (mode === 'tour') setMode('design') }}>
              <span className="shrink-0 grid place-items-center w-11 h-11 rounded-md bg-[var(--bg)] blueprint-grid !bg-[length:8px_8px]"><TopViewIcon entry={e} size={40} /></span>
              <span className="min-w-0 flex-1">
                <span className="block text-xs font-medium leading-tight break-words">{t(e.name)}</span>
                <span className="block text-[10px] text-[var(--muted)] mt-0.5">{e.size[0]}×{e.size[2]} m</span>
              </span>
            </button>
            {e.glb && <button className="absolute top-1 right-1 p-0.5 rounded text-[var(--muted)] hover:text-red-300" title={t('Retirer ce modèle et ses meubles')} aria-label={t('Retirer ce modèle et ses meubles')}
              onClick={() => useStore.getState().removeModel(e.id.slice(6))}><Trash2 size={13} /></button>}
          </div>
        ))}
      </div>
    </div>
  )
}

/** Bring in a piece of one's own: a .glb from a shop's site, Sketchfab, Polycam or Blender. */
function ImportModel() {
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const pick = async (f?: File) => {
    if (!f) return
    setBusy(true); setErr('')
    try { await useStore.getState().importModel(f) } catch (e) { setErr((e as Error).message) } finally { setBusy(false) }
  }
  return (
    <div className="space-y-1">
      <label className="btn w-full text-xs flex items-center justify-center gap-1 cursor-pointer">
        <Upload size={13} />{busy ? t('lecture du modèle…') : t('Importer un meuble 3D (.glb)')}
        <input type="file" accept=".glb,model/gltf-binary" className="hidden" onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = '' }} />
      </label>
      <div className="text-[10px] text-[var(--muted)]">{t('Le modèle d’un magasin, de Sketchfab, de Polycam ou de Blender ; sa taille est relevée à l’import.')}</div>
      {err && <div className="text-[11px] text-red-300">{err}</div>}
    </div>
  )
}

/** Wall inspector: knock it through, thicken it, change its height, or hang an opening in it. */
function WallInspector({ wallId }: { wallId: string }) {
  const { plan, design, levelId, editWall, removeWall, addOpening } = useStorePick('plan', 'design', 'levelId', 'editWall', 'removeWall', 'addOpening')
  const eff = plan ? effectiveLevel(plan, design, levelId) : null
  const wall = eff?.walls.find((w) => w.id === wallId)
  const level = plan?.levels.find((l) => l.id === levelId)
  if (!eff || !wall || !level) return <div className="text-xs text-[var(--muted)]">{t('Ce mur n’est pas sur le niveau courant.')}</div>
  const edit = design.walls[wallId] ?? {}
  const len = Math.hypot(wall.to[0] - wall.from[0], wall.to[1] - wall.from[1])
  const isAdded = eff?.added.has(wallId)
  const H = wall.height ?? level.height
  const openings = eff.openings.filter((o) => o.wall === wallId)
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <BrickWall size={15} className="text-[var(--accent)]" />
        <span className="font-semibold">{wall.exterior ? t('Mur porteur') : t('Cloison')}</span>
        <span className="text-[11px] text-[var(--muted)] ml-auto">{len.toFixed(2)} m · {isAdded ? t('ajouté') : wallId}</span>
      </div>
      {wall.exterior && <div className="text-[11px] text-amber-300/90 bg-amber-950/40 border border-amber-900/50 rounded px-2 py-1">{t('Mur porteur d’après le plan — à ne pas supprimer sans avis d’un professionnel.')}</div>}
      <label className="flex items-center gap-2 text-xs"><span className="label w-20">{t('Longueur')}</span>
        <input className="input !py-0.5" type="number" step={0.01} min={0.1} value={len.toFixed(2)}
          onChange={(e) => {
            const target = parseFloat(e.target.value)
            if (!Number.isFinite(target) || target < 0.1) return
            // stretch the wall about its start, keeping its direction
            const k = target / Math.max(len, 1e-6)
            useStore.getState().moveWall(wallId, wall.from,
              [wall.from[0] + (wall.to[0] - wall.from[0]) * k, wall.from[1] + (wall.to[1] - wall.from[1]) * k])
          }} />
        <span className="text-[var(--muted)]">m</span></label>
      <label className="flex items-center gap-2 text-xs"><span className="label w-20">{t('Épaisseur')}</span>
        <input type="range" min={0.05} max={0.5} step={0.01} value={wall.thickness} className="flex-1"
          onChange={(e) => editWall(wallId, { thickness: +e.target.value })} />
        <span className="w-12 text-right">{Math.round(wall.thickness * 100)} cm</span></label>
      <label className="flex items-center gap-2 text-xs"><span className="label w-20">{t('Hauteur')}</span>
        <input type="range" min={0.4} max={Math.max(3.2, level.height)} step={0.05} value={H} className="flex-1"
          onChange={(e) => editWall(wallId, { height: +e.target.value })} />
        <span className="w-12 text-right">{H.toFixed(2)} m</span></label>
      {(edit.thickness !== undefined || edit.height !== undefined) && (
        <button className="btn text-xs" onClick={() => editWall(wallId, { thickness: undefined, height: undefined })}>{t('Rétablir les dimensions du plan')}</button>
      )}
      <div>
        <div className="label mb-1">{t('Percer')}</div>
        <div className="flex gap-1 flex-wrap">
          {([['door', tk('Porte')], ['french', tk('Porte-fenêtre')], ['window', tk('Fenêtre')], ['hatch', tk('Passage')]] as const).map(([kind, label]) => (
            <button key={kind} className="btn text-xs" onClick={() => addOpening(wallId, len / 2, kind)}>+ {t(label)}</button>
          ))}
        </div>
        {openings.length > 0 && <div className="text-[11px] text-[var(--muted)] mt-1">{openings.length} {t('ouverture(s) dans ce mur')}</div>}
      </div>
      <button className="btn w-full flex items-center justify-center gap-1 !border-red-900 text-red-300"
        onClick={() => removeWall(wallId)}><Trash2 size={14} />{isAdded ? t('Supprimer le mur') : t('Abattre le mur')}</button>
    </div>
  )
}

/** Opening inspector: resize a window, swap a door for an opening, or brick it up. */
function OpeningInspector({ openingId }: { openingId: string }) {
  const { plan, design, levelId, editOpening, removeOpening } = useStorePick('plan', 'design', 'levelId', 'editOpening', 'removeOpening')
  const eff = plan ? effectiveLevel(plan, design, levelId) : null
  const o = eff?.openings.find((x) => x.id === openingId)
  const wall = eff?.walls.find((w) => w.id === o?.wall)
  if (!eff || !o || !wall) return <div className="text-xs text-[var(--muted)]">{t('Cette ouverture n’est pas sur le niveau courant.')}</div>
  const len = Math.hypot(wall.to[0] - wall.from[0], wall.to[1] - wall.from[1])
  const TYPES: [OpeningType, string][] = [['door', tk('Porte')], ['french', tk('Porte-fenêtre')], ['window', tk('Fenêtre')], ['hatch', tk('Passage')], ['glassblock', tk('Pavé de verre')], ['garage', tk('Porte de garage')]]
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2"><DoorOpen size={15} className="text-[var(--accent)]" /><span className="font-semibold">{t('Ouverture')}</span>
        <span className="text-[11px] text-[var(--muted)] ml-auto">{eff.added.has(openingId) ? t('ajoutée') : openingId}</span></div>
      <div className="flex items-center gap-2 text-xs"><span className="label w-20">{t('Type')}</span>
        <select className="input" value={o.type} onChange={(e) => editOpening(openingId, { type: e.target.value as OpeningType })}>
          {TYPES.map(([ty, l]) => <option key={ty} value={ty}>{t(l)}</option>)}
        </select></div>
      {([['width', tk('Largeur'), 0.4, 4], ['height', tk('Hauteur'), 0.4, 2.6], ['sill', tk('Allège'), 0, 2], ['offset', tk('Position'), 0, len]] as const).map(([k, label, min, max]) => (
        <label key={k} className="flex items-center gap-2 text-xs"><span className="label w-20">{t(label)}</span>
          <input type="range" min={min} max={max} step={0.01} value={o[k]} className="flex-1"
            onChange={(e) => editOpening(openingId, { [k]: +e.target.value })} />
          <span className="w-12 text-right">{o[k].toFixed(2)} m</span></label>
      ))}
      <button className="btn w-full flex items-center justify-center gap-1 !border-red-900 text-red-300"
        onClick={() => removeOpening(openingId)}><Trash2 size={14} />{t('Murer / supprimer')}</button>
    </div>
  )
}

/** Room inspector: name it, say what it is, choose its floor and paint, or delete it. */
function RoomInspector({ roomId }: { roomId: string }) {
  const { plan, levelId, updateRoomPlan, removeRoom, design, setRoom, teleport } = useStorePick('plan', 'levelId', 'updateRoomPlan', 'removeRoom', 'design', 'setRoom', 'teleport')
  const level = plan?.levels.find((l) => l.id === levelId)
  const room = level?.rooms.find((r) => r.id === roomId)
  if (!room || !level) return <div className="text-xs text-[var(--muted)]">{t('Cette pièce n’est pas sur le niveau courant.')}</div>
  const ov = design.rooms[roomId] ?? {}
  const c = centroid(room.polygon)
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2"><LayoutGrid size={15} className="text-[var(--accent)]" /><span className="font-semibold">{t('Pièce')}</span>
        <span className="text-[11px] text-[var(--muted)] ml-auto">{polyArea(room.polygon).toFixed(1)} m²</span></div>
      <input className="input" value={ov.name ?? room.name} onChange={(e) => updateRoomPlan(roomId, { name: e.target.value })} />
      <div className="flex items-center gap-2 text-xs"><span className="label w-16">{t('Type')}</span>
        <select className="input" value={room.type} onChange={(e) => updateRoomPlan(roomId, { type: e.target.value as Room['type'] })}>
          {Object.entries(ROOM_LABELS).map(([ty, l]) => <option key={ty} value={ty}>{t(l)}</option>)}
        </select></div>
      <div className="flex items-center gap-2 text-xs"><span className="label w-16">{t('Sol')}</span>
        <select className="input" value={ov.floor ?? room.floor} onChange={(e) => setRoom(roomId, { floor: e.target.value as FloorMaterialId })}>
          {Object.entries(FLOOR_LABELS).map(([id, l]) => <option key={id} value={id}>{t(l)}</option>)}
        </select></div>
      <div className="flex items-center gap-2 text-xs"><span className="label w-16">{t('Murs')}</span>
        <input type="color" className="h-7 w-10 bg-transparent" value={ov.wallColor ?? room.wallColor}
          onChange={(e) => setRoom(roomId, { wallColor: e.target.value })} />
        <label className="flex items-center gap-1 ml-2"><input type="checkbox" checked={ov.ceiling ?? room.ceiling}
          onChange={(e) => setRoom(roomId, { ceiling: e.target.checked })} />{t('Plafond')}</label></div>
      <BulbEditor label={t('Plafonnier')} bulb={ov.light} onChange={(light) => setRoom(roomId, { light })} />
      <Furnish key={roomId} roomId={roomId} />
      <button className="btn w-full text-xs" onClick={() => teleport(level.id, [c[0], level.elevation + 1.62, c[1]])}>{t('Visiter cette pièce')}</button>
      <button className="btn w-full flex items-center justify-center gap-1 !border-red-900 text-red-300" onClick={() => removeRoom(roomId)}>
        <Trash2 size={14} />{t('Supprimer la pièce')}</button>
    </div>
  )
}

/** Lay furniture out by the room's type: in one room, or in every empty room of the level. */
function Furnish({ roomId }: { roomId?: string }) {
  const [said, setSaid] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const run = async () => {
    setBusy(true)
    try {
      const r = await useStore.getState().furnish(roomId)
      const missing = [...new Set(r.skipped)].map((id) => (CATALOG[id] ? t(CATALOG[id].name) : id))
      setSaid(r.added ? t('{n} meubles posés.', { n: r.added }) + (missing.length ? ' ' + t('Pas la place pour : {list}.', { list: missing.join(', ') }) : '')
        : roomId ? t('Rien n’a trouvé sa place ici.') : t('Toutes les pièces ont déjà des meubles.'))
    } finally { setBusy(false) }
  }
  return (
    <div className="space-y-1">
      <button className="btn w-full text-xs flex items-center justify-center gap-1" disabled={busy} onClick={() => void run()}>
        <Wand2 size={14} />{roomId ? t('Meubler cette pièce') : t('Meubler les pièces vides')}</button>
      {said && <div className="text-[11px] text-[var(--muted)]">{said}</div>}
    </div>
  )
}

function Inspector() {
  const selectedId = useStore((s) => s.selectedId)
  const item = useStore((s) => s.design.items.find((i) => i.id === s.selectedId))
  const group = useStore((s) => selectedItems(s).length > 1)
  if (selectedId?.startsWith('room:')) return <RoomInspector roomId={selectedId.slice(5)} />
  if (selectedId?.startsWith('wall:')) return <WallInspector wallId={selectedId.slice(5)} />
  if (selectedId?.startsWith('opening:')) return <OpeningInspector openingId={selectedId.slice(8)} />
  if (selectedId?.startsWith('stair:')) return <StairInspector id={selectedId.slice(6)} />
  if (group) return <GroupInspector />
  if (item) return <ItemInspector item={item} />
  return (
    <div className="text-[var(--muted)] text-xs space-y-3">
      <div>{t('Sélectionnez un meuble, un mur ou une ouverture dans la vue 3D.')}</div>
      <Tucked />
      <button className="btn text-xs" onClick={() => useStore.setState({ shortcutsOpen: true })}>{t('Raccourcis clavier')} <kbd className="ml-1 text-[10px]">?</kbd></button>
    </div>
  )
}

function Scenes() {
  const { scenes, design, setScene, showSplats, showModel, set, refreshScenes, setMode, plan, levelId, selectedId, select, setTool, teleport } = useStorePick('scenes', 'design', 'setScene', 'showSplats', 'showModel', 'set', 'refreshScenes', 'setMode', 'plan', 'levelId', 'selectedId', 'select', 'setTool', 'teleport')
  const level = plan?.levels.find((l) => l.id === levelId)
  const num = (v: number) => Math.round(v * 100) / 100
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-1 text-xs">
        <label className="flex items-center gap-2"><input type="checkbox" checked={showSplats} onChange={(e) => set({ showSplats: e.target.checked })} />{t('Afficher les splats')}</label>
        <label className="flex items-center gap-2"><input type="checkbox" checked={showModel} onChange={(e) => set({ showModel: e.target.checked })} />{t('Afficher la maquette')}</label>
      </div>
      {scenes.length === 0 && <div className="text-xs text-[var(--muted)] space-y-2"><div>{t('Aucune reconstruction. Une vidéo d’une pièce devient un nuage 3D (splat) que vous posez dans la maquette.')}</div><button className="btn text-xs" onClick={() => setMode('capture')}>{t('Ouvrir Capture')}</button></div>}
      {scenes.map((sc) => {
        const tf = design.scenes[sc.id] ?? { position: [0, 0, 0] as [number, number, number], rotation: [0, 0, 0] as [number, number, number], scale: 1, visible: true }
        const ready = !!sc.url
        return (
          <div key={sc.id} className="rounded-lg border border-[var(--line)] bg-[var(--panel-2)] p-2 space-y-2">
            <div className="flex items-center gap-2">
              <input type="checkbox" checked={tf.visible !== false} disabled={!ready} onChange={(e) => setScene(sc.id, { visible: e.target.checked })} />
              <span className="font-medium flex-1">{sc.name ?? sc.id}</span>
              <span className="text-[10px] text-[var(--muted)]"> {ready ? t('{n}k gaussiennes', { n: ((sc.gaussians ?? 0) / 1000).toFixed(0) }) : `${sc.status?.stage ?? ''} ${Math.round((sc.status?.progress ?? 0) * 100)}%`}</span>
            </div>
            {!ready && <div className="text-[11px] text-[var(--muted)]">{sc.status?.message ?? sc.status?.state}</div>}
            {ready && (
              <>
                <div className="label">{t('Alignement sur la maquette')}</div>
                <div className="flex gap-1 flex-wrap">
                  <button className={`btn text-xs ${selectedId === `scene:${sc.id}` ? 'btn-active' : ''}`} onClick={() => { select(`scene:${sc.id}`); setTool('translate'); setMode('design') }}>Gizmo</button>
                  {level && <button className="btn text-xs"  title={t('Pose le sol estimé du splat sur le sol du niveau courant')} onClick={() => setScene(sc.id, { position: [tf.position[0], level.elevation + (sc.transform?.position[1] ?? 0) * (tf.scale / (sc.transform?.scale ?? 1)), tf.position[2]] })}>{t('Poser sur {level}', { level: level.name })}</button>}
                  <button className="btn text-xs" onClick={() => setScene(sc.id, { position: sc.transform?.position ?? [0, 0, 0], rotation: [0, 0, 0], scale: sc.transform?.scale ?? 1 })}>{t('Réinit.')}</button>
                  <button className="btn text-xs" onClick={() => { const c = centroidOf(tf); teleport(levelId, [c[0], c[1] + 1.6, c[2]], 0) }}>{t('Visiter')}</button>
                </div>
                <div className="grid grid-cols-3 gap-1 text-xs">
                  {(['x', 'y', 'z'] as const).map((ax, i) => <label key={ax} className="flex flex-col"><span className="label">{ax} (m)</span><input className="input" type="number" step={0.1} value={num(tf.position[i])} onChange={(e) => { const p = [...tf.position] as [number, number, number]; p[i] = +e.target.value; setScene(sc.id, { position: p }) }} /></label>)}
                  {(['rx', 'ry', 'rz'] as const).map((ax, i) => <label key={ax} className="flex flex-col"><span className="label">{ax} (°)</span><input className="input" type="number" step={1} value={Math.round(tf.rotation[i] * 180 / Math.PI)} onChange={(e) => { const r = [...tf.rotation] as [number, number, number]; r[i] = +e.target.value * Math.PI / 180; setScene(sc.id, { rotation: r }) }} /></label>)}
                </div>
                <label className="flex items-center gap-2 text-xs"><span className="label w-14">{t('Échelle')}</span><input type="range" min={0.05} max={5} step={0.01} value={tf.scale} onChange={(e) => setScene(sc.id, { scale: +e.target.value })} className="flex-1" /><input className="input !w-16" type="number" step={0.01} value={tf.scale} onChange={(e) => setScene(sc.id, { scale: +e.target.value })} /></label>
                <div className="text-[10px] text-[var(--muted)]">{t('Astuce : utilisez l’outil Mesurer sur une porte (0,80 m) ou une pièce connue pour trouver l’échelle.')}</div>
              </>
            )}
          </div>
        )
      })}
      <button className="btn w-full text-xs" onClick={() => void refreshScenes()}>{t('Rafraîchir')}</button>
    </div>
  )
}

/** world position of a splat scene's centre (its origin after the design transform) */
function centroidOf(tf: { position: [number, number, number] }): [number, number, number] {
  return [tf.position[0], tf.position[1], tf.position[2]]
}

function Photos() {
  const plan = useStore((s) => s.plan)
  const [room, setRoom] = useState<string>('all')
  if (!plan) return null
  const groups = Object.entries(plan.photos)
  const roomName = (id: string) => plan.levels.flatMap((l) => l.rooms.map((r) => [r.id, `${r.name} (${l.name})`] as const)).find(([rid]) => rid === id)?.[1] ?? id
  const shown = groups.filter(([rid]) => room === 'all' || rid === room)
  return (
    <div className="space-y-3">
      <select className="input" value={room} onChange={(e) => setRoom(e.target.value)}>
        <option value="all">{t('Toutes les pièces')}</option>
        {groups.map(([rid]) => <option key={rid} value={rid}>{roomName(rid)}</option>)}
      </select>
      <div className="label">{t('Plans')}</div>
      {plan.drawings.length === 0 && groups.length === 0 && <div className="text-xs text-[var(--muted)]">{t('Aucune photo. Les plans importés et les photos rangées par pièce apparaissent ici.')}</div>}
      <div className="grid grid-cols-2 gap-1">{plan.drawings.map((d) => <a key={d.id} href={dataUrl(plan.id, d.file)} target="_blank" rel="noreferrer" className="text-xs"><img src={dataUrl(plan.id, d.file)} className="w-full aspect-[4/3] object-cover rounded" loading="lazy" /><div className="truncate">{d.name}</div></a>)}</div>
      {shown.map(([rid, list]) => (
        <div key={rid}>
          <div className="label mb-1">{roomName(rid)} · {list.length}</div>
          <div className="grid grid-cols-3 gap-1">{list.map((p) => <a key={p} href={dataUrl(plan.id, p)} target="_blank" rel="noreferrer"><img src={dataUrl(plan.id, p)} className="w-full aspect-square object-cover rounded" loading="lazy" /></a>)}</div>
        </div>
      ))}
    </div>
  )
}
