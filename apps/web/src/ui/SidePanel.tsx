import { useMemo, useState, lazy, Suspense } from 'react'
import { Box, BrickWall, Copy, DoorOpen, Image as ImageIcon, Layers, LayoutGrid, Settings2, Sparkles, Trash2, Upload, Wand2, X } from 'lucide-react'
import { useStore, centroid, type PanelTab, useStorePick } from '../store/useStore'
import { CATALOG, CATALOG_LIST, CATEGORIES } from '../lib/catalog'
import { FLOOR_LABELS } from '../lib/materials'
import { api, dataUrl } from '../lib/api'
import { polyArea } from '../lib/geometry'
import type { FloorMaterialId, OpeningType, Room } from '../lib/types'
import { effectiveLevel } from '../lib/structure'
import { getLang, setLang, t, useLang } from '../lib/i18n'

// the capture / reconstruction screen is its own chunk: most sessions never open it
const Capture = lazy(() => import('./Capture').then((m) => ({ default: m.Capture })))

const TABS: { id: PanelTab; icon: React.ReactNode; label: string }[] = [
  { id: 'rooms', icon: <LayoutGrid size={15} />, label: 'Pièces' },
  { id: 'catalog', icon: <Box size={15} />, label: 'Meubles' },
  { id: 'inspector', icon: <Settings2 size={15} />, label: 'Objet' },
  { id: 'scenes', icon: <Sparkles size={15} />, label: 'Splats' },
  { id: 'photos', icon: <ImageIcon size={15} />, label: 'Photos' },
]

export function SidePanel() {
  useLang()
  const { panelTab, setPanel, panelOpen, togglePanel, mode } = useStorePick('panelTab', 'setPanel', 'panelOpen', 'togglePanel', 'mode')
  if (!panelOpen) return null
  return (
    <div className="absolute z-20 left-0 bottom-0 w-full max-h-[55vh] sm:max-h-none sm:top-[46px] sm:w-[340px] panel !rounded-none sm:!rounded-r-xl flex flex-col bg-[var(--panel)]">
      <div className="flex items-center border-b border-[var(--line)]">
        {mode === 'capture' ? <div className="px-3 py-2 text-sm font-semibold">{t('Capture & reconstruction')}</div> : TABS.map((tab) => (
          <button key={tab.id} className={`flex-1 flex items-center justify-center gap-1 py-2 text-xs border-b-2 ${panelTab === tab.id ? 'border-[var(--accent)] text-[var(--accent)]' : 'border-transparent text-[var(--muted)]'}`} onClick={() => setPanel(tab.id)}>{tab.icon}<span className="hidden sm:inline">{t(tab.label)}</span></button>
        ))}
        <button className="px-2 py-2 text-[var(--muted)] ml-auto" onClick={togglePanel}><X size={16} /></button>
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
        <Layers size={12} />Niveau — {level.name}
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
          <div className="text-[11px] text-[var(--muted)]">Altitude {level.elevation.toFixed(2)} m — les niveaux s’empilent automatiquement.</div>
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
          img.src = `/data/houses/${houseId}/${first.file}`
        })
        useStore.getState().setDrawing(first.id, { x: 0, y: 0, scale: 12 / size[0], rotation: 0, opacity: 0.55 })
      }
    } finally { setBusy(false) }
  }

  return (
    <div className="space-y-1 border-t border-[var(--line)] pt-2">
      <div className="label">{t('Plan de référence')}</div>
      <label className="btn w-full text-xs flex items-center justify-center gap-1 cursor-pointer">
        <Upload size={13} />{t(busy ? 'envoi…' : 'Importer une image de plan')}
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
          <div className="grid grid-cols-2 gap-1">
            <button className={`btn text-xs ${tool === 'calibrate' ? 'btn-active' : ''}`}
              onClick={() => { setTool('calibrate'); useStore.setState({ calibrate: { a: null, b: null }, mode: 'plan' }) }}>
              {t('Calibrer l’échelle')}
            </button>
            <button className="btn text-xs" onClick={() => setDrawing(cur.id, { hidden: !cur.hidden })}>{t(cur.hidden ? 'Afficher' : 'Masquer')}</button>
          </div>
          {tool === 'calibrate' && (
            <div className="text-[11px] bg-sky-950/50 border border-sky-900 rounded p-2 space-y-1">
              {!calibrate.a && <>Cliquez le <b>premier</b> point d’une longueur connue sur le plan.</>}
              {calibrate.a && !calibrate.b && <>Cliquez le <b>second</b> point.</>}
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

/** Rendering quality and exposure — the visual half of the app lives behind these two controls. */
function RenderSettings() {
  useLang()
  const { quality, exposure, autoExposure, set } = useStorePick('quality', 'exposure', 'autoExposure', 'set')
  return (
    <div className="space-y-1 border-t border-[var(--line)] pt-2">
      <div className="flex items-center">
        <div className="label">{t('Rendu')}</div>
        <div className="ml-auto flex gap-0.5">
          {(['fr', 'en'] as const).map((l) => (
            <button key={l} className={`btn !px-1.5 !py-0 text-[10px] ${getLang() === l ? 'btn-active' : ''}`}
              onClick={() => setLang(l)}>{l.toUpperCase()}</button>
          ))}
        </div>
      </div>
      <div className="flex gap-1">
        {([['fast', 'Fluide'], ['balanced', 'Équilibré'], ['high', 'Qualité']] as const).map(([q, label]) => (
          <button key={q} className={`btn flex-1 text-xs ${quality === q ? 'btn-active' : ''}`}
            onClick={() => { set({ quality: q }); localStorage.setItem('crib:quality', q) }}>{t(label)}</button>
        ))}
      </div>
      <label className="flex items-center gap-2 text-xs pt-1">
        <span className="label w-16">{t('Exposition')}</span>
        <input type="range" min={-1.5} max={1.5} step={0.05} value={Math.log2(exposure)} className="flex-1"
          onChange={(e) => set({ exposure: 2 ** +e.target.value, autoExposure: false })} />
        <span className="w-10 text-right">{(Math.log2(exposure) >= 0 ? '+' : '') + Math.log2(exposure).toFixed(1)}</span>
      </label>
      <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={autoExposure} onChange={(e) => set({ autoExposure: e.target.checked })} />{t('Exposition automatique')}</label>
    </div>
  )
}

function Rooms() {
  const { plan, levelId, design, setRoom, teleport, hoverRoomId, setHoverRoom, showCeilings, showRoof, showExterior, xray, sun, lights, set } = useStorePick('plan', 'levelId', 'design', 'setRoom', 'teleport', 'hoverRoomId', 'setHoverRoom', 'showCeilings', 'showRoof', 'showExterior', 'xray', 'sun', 'lights', 'set')
  const level = plan?.levels.find((l) => l.id === levelId)
  const [open, setOpen] = useState<string | null>(null)
  if (!plan || !level) return null
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-1 text-xs">
        <label className="flex items-center gap-2"><input type="checkbox" checked={showCeilings} onChange={(e) => set({ showCeilings: e.target.checked })} />{t('Plafonds')}</label>
        <label className="flex items-center gap-2"><input type="checkbox" checked={showRoof} onChange={(e) => set({ showRoof: e.target.checked })} />{t('Toiture')}</label>
        <label className="flex items-center gap-2"><input type="checkbox" checked={showExterior} onChange={(e) => set({ showExterior: e.target.checked })} />{t('Terrain')}</label>
        <label className="flex items-center gap-2"><input type="checkbox" checked={xray} onChange={(e) => set({ xray: e.target.checked })} />{t('Murs transparents')}</label>
        <label className="col-span-2 flex items-center gap-2">{t('Lumières')}
          <select className="input !py-0.5" value={lights} onChange={(e) => set({ lights: e.target.value as 'auto' | 'on' | 'off' })}>
            <option value="auto">{t('auto')}</option><option value="on">{t('allumées')}</option><option value="off">{t('éteintes')}</option>
          </select>
        </label>
        <label className="col-span-2 flex items-center gap-2">{t('Soleil')}<input type="range" min={0.05} max={0.95} step={0.01} value={sun} onChange={(e) => set({ sun: +e.target.value })} className="flex-1" /></label>
      </div>
      <Backdrop />
      <RenderSettings />
      <LevelSettings />
      <div className="label">{level.name} — {level.rooms.length} pièces · {level.rooms.filter((r) => r.type !== 'outdoor').reduce((a, r) => a + polyArea(r.polygon), 0).toFixed(0)} m²</div>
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
              <button className="btn !px-2 !py-0.5 text-xs" onClick={(e) => { e.stopPropagation(); teleport(level.id, [c[0], level.elevation + 1.62, c[1]], Math.PI) }}>Visiter</button>
            </div>
            {isOpen && (
              <div className="px-2 pb-2 space-y-2">
                <div className="flex items-center gap-2"><span className="label w-16">Nom</span><input className="input" value={eff.name} onChange={(e) => setRoom(r.id, { name: e.target.value })} /></div>
                <div className="flex items-center gap-2"><span className="label w-16">{t('Murs')}</span><input type="color" value={eff.wallColor} onChange={(e) => setRoom(r.id, { wallColor: e.target.value })} className="h-7 w-10 bg-transparent" />
                  <div className="flex gap-1 flex-wrap">{['#f4f1ea', '#e8e4dc', '#f3e6e6', '#dfe8ee', '#e3ecdc', '#f2e8d5', '#d6cfc4', '#b8c4d0', '#9aa89a', '#3a3f4a'].map((c) => <button key={c} className="w-5 h-5 rounded border border-black/30" style={{ background: c }} onClick={() => setRoom(r.id, { wallColor: c })} />)}</div>
                </div>
                <div className="flex items-center gap-2"><span className="label w-16">{t('Sol')}</span>
                  <select className="input" value={eff.floor} onChange={(e) => setRoom(r.id, { floor: e.target.value as FloorMaterialId })}>
                    {Object.entries(FLOOR_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </select>
                </div>
                <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={eff.ceiling} onChange={(e) => setRoom(r.id, { ceiling: e.target.checked })} />Plafond</label>
                {(plan.photos[r.id]?.length ?? 0) > 0 && <div className="grid grid-cols-4 gap-1">{plan.photos[r.id].slice(0, 8).map((p) => <a key={p} href={dataUrl(plan.id, p)} target="_blank" rel="noreferrer"><img src={dataUrl(plan.id, p)} className="w-full aspect-square object-cover rounded" loading="lazy" /></a>)}</div>}
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}

function Catalog() {
  const { placing, set, setMode, mode } = useStorePick('placing', 'set', 'setMode', 'mode')
  const [cat, setCat] = useState(CATEGORIES[0])
  const [q, setQ] = useState('')
  const list = useMemo(() => CATALOG_LIST.filter((e) => (q ? e.name.toLowerCase().includes(q.toLowerCase()) : e.category === cat)), [cat, q])
  return (
    <div className="space-y-2">
      <input className="input" placeholder="Rechercher…" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="flex flex-wrap gap-1">{CATEGORIES.map((c) => <button key={c} className={`btn !px-2 !py-0.5 text-xs ${cat === c && !q ? 'btn-active' : ''}`} onClick={() => { setCat(c); setQ('') }}>{t(c)}</button>)}</div>
      {placing && <div className="text-xs text-[var(--accent)]">Cliquez sur un sol pour poser « {CATALOG[placing].name} » (Maj = plusieurs). <button className="underline" onClick={() => set({ placing: null })}>{t('annuler')}</button></div>}
      <div className="grid grid-cols-2 gap-2">
        {list.map((e) => (
          <button key={e.id} className={`text-left rounded-lg border p-2 bg-[var(--panel-2)] hover:border-[var(--accent)] ${placing === e.id ? 'border-[var(--accent)]' : 'border-[var(--line)]'}`}
            onClick={() => { set({ placing: e.id }); if (mode === 'tour') setMode('design') }}>
            <div className="flex items-center gap-2"><span className="w-4 h-4 rounded" style={{ background: e.color }} /><span className="text-xs font-medium leading-tight">{t(e.name)}</span></div>
            <div className="text-[10px] text-[var(--muted)] mt-1">{e.size[0]}×{e.size[2]}×{e.size[1]} m</div>
          </button>
        ))}
      </div>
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
        <span className="font-semibold">{t(wall.exterior ? 'Mur porteur' : 'Cloison')}</span>
        <span className="text-[11px] text-[var(--muted)] ml-auto">{len.toFixed(2)} m · {isAdded ? 'ajouté' : wallId}</span>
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
          {([['door', 'Porte'], ['french', 'Porte-fenêtre'], ['window', 'Fenêtre'], ['hatch', 'Passage']] as const).map(([kind, label]) => (
            <button key={kind} className="btn text-xs" onClick={() => addOpening(wallId, len / 2, kind)}>+ {t(label)}</button>
          ))}
        </div>
        {openings.length > 0 && <div className="text-[11px] text-[var(--muted)] mt-1">{openings.length} {t('ouverture(s) dans ce mur')}</div>}
      </div>
      <button className="btn w-full flex items-center justify-center gap-1 !border-red-900 text-red-300"
        onClick={() => removeWall(wallId)}><Trash2 size={14} />{t(isAdded ? 'Supprimer le mur' : 'Abattre le mur')}</button>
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
  const TYPES: [OpeningType, string][] = [['door', 'Porte'], ['french', 'Porte-fenêtre'], ['window', 'Fenêtre'], ['hatch', 'Passage'], ['glassblock', 'Pavé de verre'], ['garage', 'Porte de garage']]
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2"><DoorOpen size={15} className="text-[var(--accent)]" /><span className="font-semibold">{t('Ouverture')}</span>
        <span className="text-[11px] text-[var(--muted)] ml-auto">{eff.added.has(openingId) ? 'ajoutée' : openingId}</span></div>
      <div className="flex items-center gap-2 text-xs"><span className="label w-20">{t('Type')}</span>
        <select className="input" value={o.type} onChange={(e) => editOpening(openingId, { type: e.target.value as OpeningType })}>
          {TYPES.map(([ty, l]) => <option key={ty} value={ty}>{t(l)}</option>)}
        </select></div>
      {([['width', 'Largeur', 0.4, 4], ['height', 'Hauteur', 0.4, 2.6], ['sill', 'Allège', 0, 2], ['offset', 'Position', 0, len]] as const).map(([k, label, min, max]) => (
        <label key={k} className="flex items-center gap-2 text-xs"><span className="label w-20">{label}</span>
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
  const TYPES: [Room['type'], string][] = [['living', 'Séjour'], ['bedroom', 'Chambre'], ['kitchen', 'Cuisine'], ['bathroom', 'Salle de bain'],
    ['wc', 'WC'], ['corridor', 'Couloir'], ['stairs', 'Escalier'], ['storage', 'Rangement'], ['laundry', 'Buanderie'], ['garage', 'Garage'], ['outdoor', 'Extérieur']]
  const c = centroid(room.polygon)
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2"><LayoutGrid size={15} className="text-[var(--accent)]" /><span className="font-semibold">{t('Pièce')}</span>
        <span className="text-[11px] text-[var(--muted)] ml-auto">{polyArea(room.polygon).toFixed(1)} m²</span></div>
      <input className="input" value={ov.name ?? room.name} onChange={(e) => updateRoomPlan(roomId, { name: e.target.value })} />
      <div className="flex items-center gap-2 text-xs"><span className="label w-16">{t('Type')}</span>
        <select className="input" value={room.type} onChange={(e) => updateRoomPlan(roomId, { type: e.target.value as Room['type'] })}>
          {TYPES.map(([ty, l]) => <option key={ty} value={ty}>{t(l)}</option>)}
        </select></div>
      <div className="flex items-center gap-2 text-xs"><span className="label w-16">{t('Sol')}</span>
        <select className="input" value={ov.floor ?? room.floor} onChange={(e) => setRoom(roomId, { floor: e.target.value as FloorMaterialId })}>
          {Object.entries(FLOOR_LABELS).map(([id, l]) => <option key={id} value={id}>{l}</option>)}
        </select></div>
      <div className="flex items-center gap-2 text-xs"><span className="label w-16">{t('Murs')}</span>
        <input type="color" className="h-7 w-10 bg-transparent" value={ov.wallColor ?? room.wallColor}
          onChange={(e) => setRoom(roomId, { wallColor: e.target.value })} />
        <label className="flex items-center gap-1 ml-2"><input type="checkbox" checked={ov.ceiling ?? room.ceiling}
          onChange={(e) => setRoom(roomId, { ceiling: e.target.checked })} />{t('Plafond')}</label></div>
      <button className="btn w-full text-xs" onClick={() => teleport(level.id, [c[0], level.elevation + 1.62, c[1]])}>{t('Visiter cette pièce')}</button>
      <button className="btn w-full flex items-center justify-center gap-1 !border-red-900 text-red-300" onClick={() => removeRoom(roomId)}>
        <Trash2 size={14} />{t('Supprimer la pièce')}</button>
    </div>
  )
}

function Inspector() {
  const { selectedId, design, updateItem, removeItem, duplicateItem, plan, setTool, tool } = useStorePick('selectedId', 'design', 'updateItem', 'removeItem', 'duplicateItem', 'plan', 'setTool', 'tool')
  if (selectedId?.startsWith('room:')) return <RoomInspector roomId={selectedId.slice(5)} />
  if (selectedId?.startsWith('wall:')) return <WallInspector wallId={selectedId.slice(5)} />
  if (selectedId?.startsWith('opening:')) return <OpeningInspector openingId={selectedId.slice(8)} />
  const item = design.items.find((i) => i.id === selectedId)
  if (!item) return <div className="text-[var(--muted)] text-xs">Sélectionnez un meuble, un mur ou une ouverture dans la vue 3D. <br /><br />Raccourcis : G déplacer · R tourner · S échelle · W tracer un mur · O percer · Suppr supprimer · Ctrl+D dupliquer · Ctrl+Z annuler.</div>
  const e = CATALOG[item.catalog]
  const num = (v: number) => Math.round(v * 100) / 100
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2"><input className="input" value={item.name ?? (e ? t(e.name) : '')} onChange={(ev) => updateItem(item.id, { name: ev.target.value })} /></div>
      <div className="flex gap-1">{(['translate', 'rotate', 'scale'] as const).map((x) => <button key={x} className={`btn flex-1 text-xs ${tool === x ? 'btn-active' : ''}`} onClick={() => setTool(x)}>{t(x === 'translate' ? 'Déplacer' : x === 'rotate' ? 'Tourner' : 'Échelle')}</button>)}</div>
      <div className="grid grid-cols-3 gap-1 text-xs">
        {(['x', 'y', 'z'] as const).map((ax, i) => (
          <label key={ax} className="flex flex-col"><span className="label">{ax}</span><input className="input" type="number" step={0.05} value={num(item.position[i])} onChange={(ev) => { const p = [...item.position] as [number, number, number]; p[i] = +ev.target.value; updateItem(item.id, { position: p }) }} /></label>
        ))}
      </div>
      <label className="flex items-center gap-2 text-xs"><span className="label w-16">{t('Rotation')}</span><input type="range" min={-180} max={180} step={5} value={Math.round(item.rotationY * 180 / Math.PI)} onChange={(ev) => updateItem(item.id, { rotationY: +ev.target.value * Math.PI / 180 })} className="flex-1" /><span className="w-10 text-right">{Math.round(item.rotationY * 180 / Math.PI)}°</span></label>
      <label className="flex items-center gap-2 text-xs"><span className="label w-16">{t('Taille')}</span><input type="range" min={0.5} max={2} step={0.05} value={item.scale[0]} onChange={(ev) => { const s = +ev.target.value; updateItem(item.id, { scale: [s, s, s] }) }} className="flex-1" /><span className="w-10 text-right">{Math.round(item.scale[0] * 100)}%</span></label>
      <div className="flex items-center gap-2 text-xs"><span className="label w-16">{t('Couleur')}</span><input type="color" value={item.color ?? e?.color ?? '#888888'} onChange={(ev) => updateItem(item.id, { color: ev.target.value })} className="h-7 w-10 bg-transparent" />
        {item.color && <button className="btn !py-0.5 text-xs" onClick={() => updateItem(item.id, { color: undefined })}>{t('défaut')}</button>}</div>
      <div className="flex items-center gap-2 text-xs"><span className="label w-16">{t('Niveau')}</span>
        <select className="input" value={item.level} onChange={(ev) => { const l = plan?.levels.find((x) => x.id === ev.target.value); if (l) updateItem(item.id, { level: l.id, position: [item.position[0], l.elevation, item.position[2]] }) }}>
          {plan?.levels.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
        </select></div>
      {e && <div className="text-[11px] text-[var(--muted)]">{t(e.name)} · {e.size[0]}×{e.size[2]} m, h {e.size[1]} m</div>}
      <button className="btn w-full text-xs" onClick={() => useStore.getState().alignToWall(item.id)}>{t('Aligner contre le mur le plus proche')}</button>
      <div className="flex gap-1">
        <button className="btn flex-1 flex items-center justify-center gap-1" onClick={() => duplicateItem(item.id)}><Copy size={14} />{t('Dupliquer')}</button>
        <button className="btn flex-1 flex items-center justify-center gap-1 !border-red-900 text-red-300" onClick={() => removeItem(item.id)}><Trash2 size={14} />{t('Supprimer')}</button>
      </div>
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
      {scenes.length === 0 && <div className="text-xs text-[var(--muted)]">Aucune reconstruction. Allez dans <button className="underline" onClick={() => setMode('capture')}>Capture</button> pour envoyer des vidéos/photos et lancer le pipeline.</div>}
      {scenes.map((sc) => {
        const tf = design.scenes[sc.id] ?? { position: [0, 0, 0] as [number, number, number], rotation: [0, 0, 0] as [number, number, number], scale: 1, visible: true }
        const ready = !!sc.url
        return (
          <div key={sc.id} className="rounded-lg border border-[var(--line)] bg-[var(--panel-2)] p-2 space-y-2">
            <div className="flex items-center gap-2">
              <input type="checkbox" checked={tf.visible !== false} disabled={!ready} onChange={(e) => setScene(sc.id, { visible: e.target.checked })} />
              <span className="font-medium flex-1">{sc.name ?? sc.id}</span>
              <span className="text-[10px] text-[var(--muted)]">{ready ? `${((sc.gaussians ?? 0) / 1000).toFixed(0)}k gaussiennes` : `${sc.status?.stage ?? ''} ${Math.round((sc.status?.progress ?? 0) * 100)}%`}</span>
            </div>
            {!ready && <div className="text-[11px] text-[var(--muted)]">{sc.status?.message ?? sc.status?.state}</div>}
            {ready && (
              <>
                <div className="label">{t('Alignement sur la maquette')}</div>
                <div className="flex gap-1 flex-wrap">
                  <button className={`btn text-xs ${selectedId === `scene:${sc.id}` ? 'btn-active' : ''}`} onClick={() => { select(`scene:${sc.id}`); setTool('translate'); setMode('design') }}>Gizmo</button>
                  {level && <button className="btn text-xs" title="Pose le sol estimé du splat sur le sol du niveau courant" onClick={() => setScene(sc.id, { position: [tf.position[0], level.elevation + (sc.transform?.position[1] ?? 0) * (tf.scale / (sc.transform?.scale ?? 1)), tf.position[2]] })}>Poser sur {level.name.replace('Rez-de-chaussée', 'RDC')}</button>}
                  <button className="btn text-xs" onClick={() => setScene(sc.id, { position: sc.transform?.position ?? [0, 0, 0], rotation: [0, 0, 0], scale: sc.transform?.scale ?? 1 })}>{t('Réinit.')}</button>
                  <button className="btn text-xs" onClick={() => { const c = centroidOf(tf); teleport(levelId, [c[0], c[1] + 1.6, c[2]], 0) }}>Visiter</button>
                </div>
                <div className="grid grid-cols-3 gap-1 text-xs">
                  {(['x', 'y', 'z'] as const).map((ax, i) => <label key={ax} className="flex flex-col"><span className="label">{ax} (m)</span><input className="input" type="number" step={0.1} value={num(tf.position[i])} onChange={(e) => { const p = [...tf.position] as [number, number, number]; p[i] = +e.target.value; setScene(sc.id, { position: p }) }} /></label>)}
                  {(['rx', 'ry', 'rz'] as const).map((ax, i) => <label key={ax} className="flex flex-col"><span className="label">{ax} (°)</span><input className="input" type="number" step={1} value={Math.round(tf.rotation[i] * 180 / Math.PI)} onChange={(e) => { const r = [...tf.rotation] as [number, number, number]; r[i] = +e.target.value * Math.PI / 180; setScene(sc.id, { rotation: r }) }} /></label>)}
                </div>
                <label className="flex items-center gap-2 text-xs"><span className="label w-14">Échelle</span><input type="range" min={0.05} max={5} step={0.01} value={tf.scale} onChange={(e) => setScene(sc.id, { scale: +e.target.value })} className="flex-1" /><input className="input !w-16" type="number" step={0.01} value={tf.scale} onChange={(e) => setScene(sc.id, { scale: +e.target.value })} /></label>
                <div className="text-[10px] text-[var(--muted)]">Astuce : utilisez l’outil Mesurer sur une porte (0,80 m) ou une pièce connue pour trouver l’échelle.</div>
              </>
            )}
          </div>
        )
      })}
      <button className="btn w-full text-xs" onClick={() => void refreshScenes()}>Rafraîchir</button>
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
  const roomName = (id: string) => plan.levels.flatMap((l) => l.rooms.map((r) => [r.id, `${r.name} (${l.name.replace('Rez-de-chaussée', 'RDC')})`] as const)).find(([rid]) => rid === id)?.[1] ?? id
  const shown = groups.filter(([rid]) => room === 'all' || rid === room)
  return (
    <div className="space-y-3">
      <select className="input" value={room} onChange={(e) => setRoom(e.target.value)}>
        <option value="all">Toutes les pièces</option>
        {groups.map(([rid]) => <option key={rid} value={rid}>{roomName(rid)}</option>)}
      </select>
      <div className="label">Plans</div>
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
