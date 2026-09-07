import { useMemo, useState } from 'react'
import { Box, Copy, Image as ImageIcon, LayoutGrid, Settings2, Sparkles, Trash2, X } from 'lucide-react'
import { useStore, centroid, type PanelTab } from '../store/useStore'
import { CATALOG, CATALOG_LIST, CATEGORIES } from '../lib/catalog'
import { FLOOR_LABELS } from '../lib/materials'
import { dataUrl } from '../lib/api'
import { polyArea } from '../lib/geometry'
import type { FloorMaterialId } from '../lib/types'
import { Capture } from './Capture'

const TABS: { id: PanelTab; icon: React.ReactNode; label: string }[] = [
  { id: 'rooms', icon: <LayoutGrid size={15} />, label: 'Pièces' },
  { id: 'catalog', icon: <Box size={15} />, label: 'Meubles' },
  { id: 'inspector', icon: <Settings2 size={15} />, label: 'Objet' },
  { id: 'scenes', icon: <Sparkles size={15} />, label: 'Splats' },
  { id: 'photos', icon: <ImageIcon size={15} />, label: 'Photos' },
]

export function SidePanel() {
  const { panelTab, setPanel, panelOpen, togglePanel, mode } = useStore()
  if (!panelOpen) return null
  return (
    <div className="absolute z-20 left-0 bottom-0 w-full max-h-[55vh] sm:max-h-none sm:top-[46px] sm:w-[340px] panel !rounded-none sm:!rounded-r-xl flex flex-col bg-[var(--panel)]">
      <div className="flex items-center border-b border-[var(--line)]">
        {mode === 'capture' ? <div className="px-3 py-2 text-sm font-semibold">Capture & reconstruction</div> : TABS.map((t) => (
          <button key={t.id} className={`flex-1 flex items-center justify-center gap-1 py-2 text-xs border-b-2 ${panelTab === t.id ? 'border-[var(--accent)] text-[var(--accent)]' : 'border-transparent text-[var(--muted)]'}`} onClick={() => setPanel(t.id)}>{t.icon}<span className="hidden sm:inline">{t.label}</span></button>
        ))}
        <button className="px-2 py-2 text-[var(--muted)] ml-auto" onClick={togglePanel}><X size={16} /></button>
      </div>
      <div className="scroll flex-1 p-3 text-sm">
        {mode === 'capture' ? <Capture /> : (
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

function Rooms() {
  const { plan, levelId, design, setRoom, teleport, hoverRoomId, setHoverRoom, showCeilings, showRoof, showExterior, xray, sun, set } = useStore()
  const level = plan?.levels.find((l) => l.id === levelId)
  const [open, setOpen] = useState<string | null>(null)
  if (!plan || !level) return null
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-1 text-xs">
        <label className="flex items-center gap-2"><input type="checkbox" checked={showCeilings} onChange={(e) => set({ showCeilings: e.target.checked })} />Plafonds</label>
        <label className="flex items-center gap-2"><input type="checkbox" checked={showRoof} onChange={(e) => set({ showRoof: e.target.checked })} />Toiture</label>
        <label className="flex items-center gap-2"><input type="checkbox" checked={showExterior} onChange={(e) => set({ showExterior: e.target.checked })} />Terrain</label>
        <label className="flex items-center gap-2"><input type="checkbox" checked={xray} onChange={(e) => set({ xray: e.target.checked })} />Murs transparents</label>
        <label className="col-span-2 flex items-center gap-2">Soleil<input type="range" min={0.05} max={0.95} step={0.01} value={sun} onChange={(e) => set({ sun: +e.target.value })} className="flex-1" /></label>
      </div>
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
                <div className="flex items-center gap-2"><span className="label w-16">Murs</span><input type="color" value={eff.wallColor} onChange={(e) => setRoom(r.id, { wallColor: e.target.value })} className="h-7 w-10 bg-transparent" />
                  <div className="flex gap-1 flex-wrap">{['#f4f1ea', '#e8e4dc', '#f3e6e6', '#dfe8ee', '#e3ecdc', '#f2e8d5', '#d6cfc4', '#b8c4d0', '#9aa89a', '#3a3f4a'].map((c) => <button key={c} className="w-5 h-5 rounded border border-black/30" style={{ background: c }} onClick={() => setRoom(r.id, { wallColor: c })} />)}</div>
                </div>
                <div className="flex items-center gap-2"><span className="label w-16">Sol</span>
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
  const { placing, set, setMode, mode } = useStore()
  const [cat, setCat] = useState(CATEGORIES[0])
  const [q, setQ] = useState('')
  const list = useMemo(() => CATALOG_LIST.filter((e) => (q ? e.name.toLowerCase().includes(q.toLowerCase()) : e.category === cat)), [cat, q])
  return (
    <div className="space-y-2">
      <input className="input" placeholder="Rechercher…" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="flex flex-wrap gap-1">{CATEGORIES.map((c) => <button key={c} className={`btn !px-2 !py-0.5 text-xs ${cat === c && !q ? 'btn-active' : ''}`} onClick={() => { setCat(c); setQ('') }}>{c}</button>)}</div>
      {placing && <div className="text-xs text-[var(--accent)]">Cliquez sur un sol pour poser « {CATALOG[placing].name} » (Maj = plusieurs). <button className="underline" onClick={() => set({ placing: null })}>annuler</button></div>}
      <div className="grid grid-cols-2 gap-2">
        {list.map((e) => (
          <button key={e.id} className={`text-left rounded-lg border p-2 bg-[var(--panel-2)] hover:border-[var(--accent)] ${placing === e.id ? 'border-[var(--accent)]' : 'border-[var(--line)]'}`}
            onClick={() => { set({ placing: e.id }); if (mode === 'tour') setMode('design') }}>
            <div className="flex items-center gap-2"><span className="w-4 h-4 rounded" style={{ background: e.color }} /><span className="text-xs font-medium leading-tight">{e.name}</span></div>
            <div className="text-[10px] text-[var(--muted)] mt-1">{e.size[0]}×{e.size[2]}×{e.size[1]} m</div>
          </button>
        ))}
      </div>
    </div>
  )
}

function Inspector() {
  const { selectedId, design, updateItem, removeItem, duplicateItem, plan, setTool, tool } = useStore()
  const item = design.items.find((i) => i.id === selectedId)
  if (!item) return <div className="text-[var(--muted)] text-xs">Sélectionnez un meuble dans la vue 3D ou sur le plan. <br /><br />Raccourcis : G déplacer · R tourner · S échelle · Suppr supprimer · Ctrl+D dupliquer · Ctrl+Z annuler.</div>
  const e = CATALOG[item.catalog]
  const num = (v: number) => Math.round(v * 100) / 100
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2"><input className="input" value={item.name ?? e?.name ?? ''} onChange={(ev) => updateItem(item.id, { name: ev.target.value })} /></div>
      <div className="flex gap-1">{(['translate', 'rotate', 'scale'] as const).map((t) => <button key={t} className={`btn flex-1 text-xs ${tool === t ? 'btn-active' : ''}`} onClick={() => setTool(t)}>{t === 'translate' ? 'Déplacer' : t === 'rotate' ? 'Tourner' : 'Échelle'}</button>)}</div>
      <div className="grid grid-cols-3 gap-1 text-xs">
        {(['x', 'y', 'z'] as const).map((ax, i) => (
          <label key={ax} className="flex flex-col"><span className="label">{ax}</span><input className="input" type="number" step={0.05} value={num(item.position[i])} onChange={(ev) => { const p = [...item.position] as [number, number, number]; p[i] = +ev.target.value; updateItem(item.id, { position: p }) }} /></label>
        ))}
      </div>
      <label className="flex items-center gap-2 text-xs"><span className="label w-16">Rotation</span><input type="range" min={-180} max={180} step={5} value={Math.round(item.rotationY * 180 / Math.PI)} onChange={(ev) => updateItem(item.id, { rotationY: +ev.target.value * Math.PI / 180 })} className="flex-1" /><span className="w-10 text-right">{Math.round(item.rotationY * 180 / Math.PI)}°</span></label>
      <label className="flex items-center gap-2 text-xs"><span className="label w-16">Taille</span><input type="range" min={0.5} max={2} step={0.05} value={item.scale[0]} onChange={(ev) => { const s = +ev.target.value; updateItem(item.id, { scale: [s, s, s] }) }} className="flex-1" /><span className="w-10 text-right">{Math.round(item.scale[0] * 100)}%</span></label>
      <div className="flex items-center gap-2 text-xs"><span className="label w-16">Couleur</span><input type="color" value={item.color ?? e?.color ?? '#888888'} onChange={(ev) => updateItem(item.id, { color: ev.target.value })} className="h-7 w-10 bg-transparent" />
        {item.color && <button className="btn !py-0.5 text-xs" onClick={() => updateItem(item.id, { color: undefined })}>défaut</button>}</div>
      <div className="flex items-center gap-2 text-xs"><span className="label w-16">Niveau</span>
        <select className="input" value={item.level} onChange={(ev) => { const l = plan?.levels.find((x) => x.id === ev.target.value); if (l) updateItem(item.id, { level: l.id, position: [item.position[0], l.elevation, item.position[2]] }) }}>
          {plan?.levels.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
        </select></div>
      {e && <div className="text-[11px] text-[var(--muted)]">{e.name} · {e.size[0]}×{e.size[2]} m, h {e.size[1]} m</div>}
      <div className="flex gap-1">
        <button className="btn flex-1 flex items-center justify-center gap-1" onClick={() => duplicateItem(item.id)}><Copy size={14} />Dupliquer</button>
        <button className="btn flex-1 flex items-center justify-center gap-1 !border-red-900 text-red-300" onClick={() => removeItem(item.id)}><Trash2 size={14} />Supprimer</button>
      </div>
    </div>
  )
}

function Scenes() {
  const { scenes, design, setScene, showSplats, showModel, set, refreshScenes, setMode, plan, levelId, selectedId, select, setTool, teleport } = useStore()
  const level = plan?.levels.find((l) => l.id === levelId)
  const num = (v: number) => Math.round(v * 100) / 100
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-1 text-xs">
        <label className="flex items-center gap-2"><input type="checkbox" checked={showSplats} onChange={(e) => set({ showSplats: e.target.checked })} />Afficher les splats</label>
        <label className="flex items-center gap-2"><input type="checkbox" checked={showModel} onChange={(e) => set({ showModel: e.target.checked })} />Afficher la maquette</label>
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
                <div className="label">Alignement sur la maquette</div>
                <div className="flex gap-1 flex-wrap">
                  <button className={`btn text-xs ${selectedId === `scene:${sc.id}` ? 'btn-active' : ''}`} onClick={() => { select(`scene:${sc.id}`); setTool('translate'); setMode('design') }}>Gizmo</button>
                  {level && <button className="btn text-xs" title="Pose le sol estimé du splat sur le sol du niveau courant" onClick={() => setScene(sc.id, { position: [tf.position[0], level.elevation + (sc.transform?.position[1] ?? 0) * (tf.scale / (sc.transform?.scale ?? 1)), tf.position[2]] })}>Poser sur {level.name.replace('Rez-de-chaussée', 'RDC')}</button>}
                  <button className="btn text-xs" onClick={() => setScene(sc.id, { position: sc.transform?.position ?? [0, 0, 0], rotation: [0, 0, 0], scale: sc.transform?.scale ?? 1 })}>Réinit.</button>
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
