// The selection panel for furniture and stairs: one piece with its exact sizes and what is wrong
// with where it stands, several pieces with the tools to line them up, a flight with its numbers.
import { AlignCenterHorizontal, AlignCenterVertical, AlignEndHorizontal, AlignEndVertical, AlignHorizontalDistributeCenter, AlignStartHorizontal, AlignStartVertical, AlignVerticalDistributeCenter, ArrowDownToLine, ArrowUpToLine, ChevronLeft, ChevronRight, Copy, ExternalLink, Eye, EyeOff, Lock, LockOpen, RotateCcw, RotateCw, Trash2, TriangleAlert } from 'lucide-react'
import { useShallow } from 'zustand/react/shallow'
import { issuesOf, selectedItems, useStore, useStorePick } from '../store/useStore'
import { CATALOG, CATALOG_LIST } from '../lib/catalog'
import { align, distribute, rotateGroup, type Edge } from '../lib/arrange'
import { comfortable } from '../lib/stairs'
import { PRICES } from '../lib/prices'
import { restingHeights, type Issue } from '../lib/clearance'
import type { Bulb, DesignItem } from '../lib/types'
import { t, tk } from '../lib/i18n'

const nameOf = (it?: DesignItem) => (it ? it.name ?? (CATALOG[it.catalog] ? t(CATALOG[it.catalog].name) : it.catalog) : '')
const NONE: Issue[] = []
const deg = (r: number) => Math.round((r * 180) / Math.PI)

const BULBS: [string, string][] = [[tk('chaud'), '#ffd9a8'], [tk('neutre'), '#fff1e0'], [tk('froid'), '#dbe9ff']]

/** A bulb: white from warm to cool or any colour, how bright, and whether it follows the day. */
export function BulbEditor({ bulb, onChange, label }: { bulb?: Bulb; onChange: (b: Bulb) => void; label: string }) {
  const color = bulb?.color ?? BULBS[0][1]
  const set = (patch: Bulb) => onChange({ ...bulb, ...patch })
  return (
    <div className="rounded-lg border border-[var(--line)] p-2 text-xs space-y-2">
      <div className="label">{label}</div>
      <div className="flex items-center gap-1">
        {BULBS.map(([name, c]) => <button key={c} className={`btn flex-1 !py-0.5 text-xs ${color === c ? 'btn-active' : ''}`} onClick={() => set({ color: c })}>{t(name)}</button>)}
        <input type="color" className="h-7 w-9 bg-transparent" aria-label={t('Couleur')} value={color} onChange={(e) => set({ color: e.target.value })} />
      </div>
      <label className="flex items-center gap-2"><span className="label w-16">{t('Puissance')}</span>
        <input type="range" min={0} max={3} step={0.1} value={bulb?.power ?? 1} onChange={(e) => set({ power: +e.target.value })} className="flex-1" />
        <span className="w-9 text-right tabular-nums text-[var(--muted)]">{Math.round((bulb?.power ?? 1) * 100)}%</span></label>
      <select className="input" aria-label={label} value={bulb?.on === true ? 'on' : bulb?.on === false ? 'off' : 'auto'}
        onChange={(e) => set({ on: e.target.value === 'on' ? true : e.target.value === 'off' ? false : undefined })}>
        <option value="auto">{t('selon l’heure')}</option><option value="on">{t('toujours allumée')}</option><option value="off">{t('éteinte')}</option>
      </select>
    </div>
  )
}

function Issues({ list }: { list: Issue[] }) {
  const items = useStore((s) => s.design.items)
  if (!list.length) return null
  const say = (i: Issue) => i.kind === 'overlap' ? t('Empiète sur « {name} »', { name: nameOf(items.find((x) => x.id === i.other)) })
    : i.kind === 'wall' ? t('Traverse un mur') : i.kind === 'door' ? t('Gêne le passage d’une porte')
    : i.kind === 'walkway' ? t('Ne laisse que {cm} cm pour passer (60 au minimum, 75 pour être à l’aise)', { cm: Math.round((i.value ?? 0) * 100) })
    : i.kind === 'front' ? (i.other?.startsWith('wall:') ? t('Ne peut pas s’ouvrir en grand : un mur à moins de 50 cm devant')
      : t('Ne peut pas s’ouvrir en grand : « {name} » est à moins de 50 cm devant', { name: nameOf(items.find((x) => x.id === i.other)) }))
    : (i.value ?? 0) < 1.5 ? t('Écran trop près du canapé : {cm} cm', { cm: Math.round((i.value ?? 0) * 100) }) : t('Écran trop loin du canapé : {cm} cm', { cm: Math.round((i.value ?? 0) * 100) })
  const hard = list.some((i) => !i.soft)
  return (
    <div className={`rounded-lg border p-2 text-xs space-y-1 ${hard ? 'border-red-900/70 bg-red-950/30' : 'border-amber-900/70 bg-amber-950/30'}`} role="status">
      {list.map((i, n) => <div key={n} className={`flex items-start gap-1.5 ${i.soft ? 'text-amber-300' : 'text-red-300'}`}><TriangleAlert size={13} className="shrink-0 mt-0.5" />{say(i)}</div>)}
    </div>
  )
}

export function ItemInspector({ item }: { item: DesignItem }) {
  const { updateItem, removeItem, duplicateItem, plan, setTool, tool } = useStorePick('updateItem', 'removeItem', 'duplicateItem', 'plan', 'setTool', 'tool')
  const issues = useStore((s) => issuesOf(s).get(item.id)) ?? NONE
  const e = CATALOG[item.catalog]
  const num = (v: number) => Math.round(v * 100) / 100
  // sizes in centimetres, what a tape measure and a shop listing give
  const size = (k: 0 | 1 | 2) => Math.round((e?.size[k] ?? 1) * item.scale[k] * 100)
  const setSize = (k: 0 | 1 | 2, cm: number) => {
    if (!e || !(cm > 0)) return
    const s = [...item.scale] as DesignItem['scale']
    s[k] = cm / 100 / e.size[k]
    updateItem(item.id, { scale: s })
  }
  // where it can rest: the floor, or the top of whatever is under it
  const rests = useStore(useShallow((s) => restingHeights(item, s.design.items, s.plan?.levels.find((l) => l.id === item.level)?.elevation ?? 0)))
  const below = rests.filter((h) => h < item.position[1] - 0.004).pop(), above = rests.find((h) => h > item.position[1] + 0.004)
  const rest = (h: number) => updateItem(item.id, { position: [item.position[0], h, item.position[2]] })
  // the other pieces of its kind: step through them where it stands, its back kept where it was
  const kin = e ? CATALOG_LIST.filter((x) => x.category === e.category && (x === e || !x.family || (x.family.side === 'right' && !x.family.bed))) : []
  const swap = (by: number) => {
    const next = kin[(kin.indexOf(e) + by + kin.length) % kin.length]
    const shift = (next.size[2] - e.size[2] * item.scale[2]) / 2 // local +z is the front
    updateItem(item.id, {
      catalog: next.id, scale: [1, 1, 1], name: undefined, color: undefined,
      position: [item.position[0] + Math.sin(item.rotationY) * shift, item.position[1], item.position[2] + Math.cos(item.rotationY) * shift],
    })
  }
  return (
    <div className="space-y-3">
      <input className="input" aria-label={t('Nom')} value={nameOf(item)} onChange={(ev) => updateItem(item.id, { name: ev.target.value })} />
      <Issues list={issues} />
      {e?.light && <BulbEditor label={t('Ampoule')} bulb={item.light} onChange={(light) => updateItem(item.id, { light })} />}
      {e?.family && (() => {
        const f = e.family
        const to = (side: typeof f.side, bed: boolean) => { const n = CATALOG_LIST.find((x) => x.family?.group === f.group && x.family.side === side && x.family.bed === bed); if (n) updateItem(item.id, { catalog: n.id }) }
        return (
          <div className="rounded-lg border border-[var(--line)] p-2 text-xs space-y-2">
            <label className="flex items-center gap-2"><input type="checkbox" checked={f.bed} onChange={(ev) => to(f.side, ev.target.checked)} />{t('Ouvert en lit')}</label>
            <div className="flex gap-1">
              <button className={`btn flex-1 text-xs ${f.side === 'left' ? 'btn-active' : ''}`} onClick={() => to('left', f.bed)}>{t('Angle à gauche')}</button>
              <button className={`btn flex-1 text-xs ${f.side === 'right' ? 'btn-active' : ''}`} onClick={() => to('right', f.bed)}>{t('Angle à droite')}</button>
            </div>
          </div>
        )
      })()}
      {kin.length > 1 && kin.includes(e) && (
        <div className="flex items-center gap-1 text-xs">
          <button className="btn !px-1.5" title={t('Modèle précédent')} aria-label={t('Modèle précédent')} onClick={() => swap(-1)}><ChevronLeft size={14} /></button>
          <span className="flex-1 truncate text-center text-[var(--muted)]">{t('Remplacer')} · {kin.indexOf(e) + 1}/{kin.length} · {t(e.name)}</span>
          <button className="btn !px-1.5" title={t('Modèle suivant')} aria-label={t('Modèle suivant')} onClick={() => swap(1)}><ChevronRight size={14} /></button>
        </div>
      )}
      <div className="flex gap-1">{(['translate', 'rotate', 'scale'] as const).map((x) => <button key={x} className={`btn flex-1 text-xs ${tool === x ? 'btn-active' : ''}`} onClick={() => setTool(x)}>{x === 'translate' ? t('Déplacer') : x === 'rotate' ? t('Tourner') : t('Échelle')}</button>)}</div>
      <div className="grid grid-cols-3 gap-1 text-xs">
        {(['x', 'y', 'z'] as const).map((ax, i) => (
          <label key={ax} className="flex flex-col"><span className="label">{ax} (m)</span><input className="input" type="number" step={0.05} value={num(item.position[i])} onChange={(ev) => { const p = [...item.position] as DesignItem['position']; p[i] = +ev.target.value; updateItem(item.id, { position: p }) }} /></label>
        ))}
        {e && ([[0, t('Largeur')], [2, t('Profondeur')], [1, t('Hauteur')]] as const).map(([k, label]) => (
          <label key={k} className="flex flex-col"><span className="label">{label} (cm)</span><input className="input" type="number" min={1} step={1} value={size(k)} onChange={(ev) => setSize(k, +ev.target.value)} /></label>
        ))}
      </div>
      {(below !== undefined || above !== undefined) && (
        <div className="flex gap-1">
          <button className="btn flex-1 flex items-center justify-center gap-1 text-xs" disabled={below === undefined} title={t('Descendre sur ce qui est dessous (ou le sol)')}
            onClick={() => below !== undefined && rest(below)}><ArrowDownToLine size={14} />{t('Poser plus bas')}</button>
          <button className="btn flex-1 flex items-center justify-center gap-1 text-xs" disabled={above === undefined} title={t('Monter sur le meuble qui est à cet endroit')}
            onClick={() => above !== undefined && rest(above)}><ArrowUpToLine size={14} />{t('Poser dessus')}</button>
        </div>
      )}
      <label className="flex items-center gap-2 text-xs"><span className="label w-16">{t('Rotation')}</span>
        <input type="range" min={-180} max={180} step={5} value={deg(item.rotationY)} onChange={(ev) => updateItem(item.id, { rotationY: +ev.target.value * Math.PI / 180 })} className="flex-1" />
        <input className="input !w-16" type="number" step={1} aria-label={t('Rotation')} value={deg(item.rotationY)} onChange={(ev) => updateItem(item.id, { rotationY: +ev.target.value * Math.PI / 180 })} /></label>
      <div className="flex items-center gap-2 text-xs"><span className="label w-16">{t('Couleur')}</span><input type="color" value={item.color ?? e?.color ?? '#888888'} onChange={(ev) => updateItem(item.id, { color: ev.target.value })} className="h-7 w-10 bg-transparent" />
        {item.color && <button className="btn !py-0.5 text-xs" onClick={() => updateItem(item.id, { color: undefined })}>{t('défaut')}</button>}
        {item.scale.some((v) => v !== 1) && <button className="btn !py-0.5 text-xs ml-auto" onClick={() => updateItem(item.id, { scale: [1, 1, 1] })}>{t('Taille d’origine')}</button>}</div>
      <div className="flex items-center gap-2 text-xs"><span className="label w-16">{t('Niveau')}</span>
        <select className="input" value={item.level} onChange={(ev) => { const l = plan?.levels.find((x) => x.id === ev.target.value); if (l) updateItem(item.id, { level: l.id, position: [item.position[0], l.elevation, item.position[2]] }) }}>
          {plan?.levels.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
        </select></div>
      {/* what it really costs and where to buy it: the budget and the project sheet use them */}
      <div className="grid grid-cols-[5rem_1fr] gap-1 text-xs">
        <label className="flex flex-col"><span className="label">{t('Prix (€)')}</span>
          <input className="input" type="number" min={0} step={1} placeholder={PRICES[item.catalog] ? `~${PRICES[item.catalog]}` : ''} value={item.price ?? ''}
            onChange={(ev) => updateItem(item.id, { price: ev.target.value === '' ? undefined : Math.max(0, +ev.target.value) })} /></label>
        <label className="flex flex-col min-w-0"><span className="label">{t('Lien d’achat')}</span>
          <span className="flex gap-1">
            <input className="input min-w-0" type="url" placeholder="https://…" value={item.link ?? ''} onChange={(ev) => updateItem(item.id, { link: ev.target.value.trim() || undefined })} />
            {/^https?:\/\//i.test(item.link ?? '') && <a className="btn !px-1.5 grid place-items-center" href={item.link} target="_blank" rel="noopener noreferrer" title={t('Ouvrir')} aria-label={t('Ouvrir')}><ExternalLink size={13} /></a>}
          </span></label>
      </div>
      <button className="btn w-full text-xs" onClick={() => useStore.getState().alignToWall(item.id)}>{t('Aligner contre le mur le plus proche')}</button>
      <div className="flex gap-1">
        <button className={`btn flex-1 flex items-center justify-center gap-1 text-xs ${item.locked ? 'btn-active' : ''}`} title={t('Verrouillé : un clic dans la vue le traverse')}
          onClick={() => updateItem(item.id, { locked: !item.locked || undefined })}>{item.locked ? <Lock size={14} /> : <LockOpen size={14} />}{item.locked ? t('Verrouillé') : t('Verrouiller')}</button>
        <button className={`btn flex-1 flex items-center justify-center gap-1 text-xs ${item.hidden ? 'btn-active' : ''}`} title={t('Masqué : gardé dans le projet et le budget, pas dessiné')}
          onClick={() => updateItem(item.id, { hidden: !item.hidden || undefined })}>{item.hidden ? <EyeOff size={14} /> : <Eye size={14} />}{item.hidden ? t('Masqué') : t('Masquer')}</button>
      </div>
      <div className="flex gap-1">
        <button className="btn flex-1 flex items-center justify-center gap-1" onClick={() => duplicateItem(item.id)}><Copy size={14} />{t('Dupliquer')}</button>
        <button className="btn flex-1 flex items-center justify-center gap-1 !border-red-900 text-red-300" onClick={() => removeItem(item.id)}><Trash2 size={14} />{t('Supprimer')}</button>
      </div>
    </div>
  )
}

/** Pieces a click cannot reach any more: the locked and the hidden, each one click from the inspector. */
export function Tucked() {
  const levelId = useStore((s) => s.levelId)
  const items = useStore(useShallow((s) => s.design.items.filter((i) => i.level === levelId && (i.locked || i.hidden))))
  const select = useStore((s) => s.select)
  if (!items.length) return null
  return (
    <div className="space-y-1">
      <div className="label">{t('Verrouillés et masqués')}</div>
      {items.map((i) => (
        <button key={i.id} className="btn w-full flex items-center gap-2 text-xs text-left" onClick={() => select(i.id)}>
          {i.hidden ? <EyeOff size={13} /> : <Lock size={13} />}<span className="truncate">{nameOf(i)}</span>
        </button>
      ))}
    </div>
  )
}

const ALIGN: [0 | 1, Edge, React.ReactNode, string][] = [
  [0, 'start', <AlignStartVertical size={15} />, tk('Aligner à gauche')], [0, 'center', <AlignCenterVertical size={15} />, tk('Centrer horizontalement')], [0, 'end', <AlignEndVertical size={15} />, tk('Aligner à droite')],
  [1, 'start', <AlignStartHorizontal size={15} />, tk('Aligner en haut')], [1, 'center', <AlignCenterHorizontal size={15} />, tk('Centrer verticalement')], [1, 'end', <AlignEndHorizontal size={15} />, tk('Aligner en bas')],
]

/** Several pieces: line them up, space them out, turn them together. */
export function GroupInspector() {
  const ids = useStore(useShallow(selectedItems))
  const items = useStore((s) => s.design.items)
  const issues = useStore(issuesOf)
  const picked = items.filter((i) => ids.includes(i.id))
  const st = useStore.getState()
  const clashes = picked.filter((i) => issues.has(i.id)).length
  const icon = 'btn !px-0 h-8 grid place-items-center'
  return (
    <div className="space-y-3">
      <div className="font-medium">{t('{n} meubles sélectionnés', { n: picked.length })}</div>
      {clashes > 0 && <div className="text-xs text-red-300 flex items-center gap-1.5"><TriangleAlert size={13} />{t('{n} mal placé(s) : sélectionnez-les un par un pour voir pourquoi', { n: clashes })}</div>}
      <div className="label">{t('Aligner')}</div>
      <div className="grid grid-cols-6 gap-1">
        {ALIGN.map(([axis, edge, ic, title]) => <button key={title} className={icon} title={t(title)} aria-label={t(title)} onClick={() => st.updateItems(align(picked, axis, edge))}>{ic}</button>)}
      </div>
      <div className="grid grid-cols-2 gap-1">
        <button className="btn text-xs flex items-center justify-center gap-1" disabled={picked.length < 3} onClick={() => st.updateItems(distribute(picked, 0))}><AlignHorizontalDistributeCenter size={14} />{t('Espacer en largeur')}</button>
        <button className="btn text-xs flex items-center justify-center gap-1" disabled={picked.length < 3} onClick={() => st.updateItems(distribute(picked, 1))}><AlignVerticalDistributeCenter size={14} />{t('Espacer en hauteur')}</button>
        <button className="btn text-xs flex items-center justify-center gap-1" onClick={() => st.updateItems(rotateGroup(picked, Math.PI / 2))}><RotateCcw size={14} />{t('90° à gauche')}</button>
        <button className="btn text-xs flex items-center justify-center gap-1" onClick={() => st.updateItems(rotateGroup(picked, -Math.PI / 2))}><RotateCw size={14} />{t('90° à droite')}</button>
      </div>
      <div className="flex gap-1">
        <button className="btn flex-1 flex items-center justify-center gap-1" onClick={() => st.duplicateItems(ids)}><Copy size={14} />{t('Dupliquer')}</button>
        <button className="btn flex-1 flex items-center justify-center gap-1 !border-red-900 text-red-300" onClick={() => st.removeItems(ids)}><Trash2 size={14} />{t('Supprimer')}</button>
      </div>
      <div className="text-[11px] text-[var(--muted)]">{t('Flèches : décaler · [ et ] : tourner · Maj+clic : ajouter ou retirer')}</div>
    </div>
  )
}

export function StairInspector({ id }: { id: string }) {
  const s = useStore((st) => st.plan?.levels.flatMap((l) => l.stairs ?? []).find((x) => x.id === id))
  if (!s) return null
  const cm = (v: number) => (v * 100).toFixed(1)
  const ok = comfortable(s)
  return (
    <div className="space-y-3 text-xs">
      <div className="font-medium text-sm">{t('Escalier droit')}</div>
      <div className="grid grid-cols-2 gap-y-1">
        <span className="text-[var(--muted)]">{t('Marches')}</span><span>{s.steps}</span>
        <span className="text-[var(--muted)]">{t('Hauteur de marche')}</span><span>{cm(s.rise)} cm</span>
        <span className="text-[var(--muted)]">{t('Giron')}</span><span>{cm(s.run)} cm</span>
        <span className="text-[var(--muted)]">{t('Largeur')}</span><span>{cm(s.width)} cm</span>
      </div>
      <div className={ok ? 'text-[var(--accent-2)]' : 'text-amber-300'}>
        {ok ? t('Confortable : 2 hauteurs + 1 giron = {v} cm', { v: cm(2 * s.rise + s.run) })
          : t('Peu confortable : 2 hauteurs + 1 giron = {v} cm, visez 60 à 65 (allongez ou raccourcissez la volée)', { v: cm(2 * s.rise + s.run) })}
      </div>
      <button className="btn w-full flex items-center justify-center gap-1 !border-red-900 text-red-300" onClick={() => useStore.getState().removeStair(id)}><Trash2 size={14} />{t('Supprimer l’escalier')}</button>
    </div>
  )
}
