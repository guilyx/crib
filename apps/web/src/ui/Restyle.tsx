// AI restyle that keeps the room as it is: the view's depth and edges, rendered from the geometry,
// hold an image model (ComfyUI, on this computer) to the real walls, windows and furniture.
import { useEffect, useState } from 'react'
import { Download, Loader2, Palette, X } from 'lucide-react'
import { aiSettings, comfyModels, comfyRestyle, saveAISettings } from '../lib/ai'
import { t, tk, useLang } from '../lib/i18n'
import { sceneRef, useStore } from '../store/useStore'

const stamp = () => new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')
const save = (blob: Blob, name: string) => {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 5000)
}

const STYLES = [
  { name: tk('Japandi'), prompt: 'japandi interior, light oak, linen, beige and black accents, soft daylight' },
  { name: tk('Scandinave'), prompt: 'scandinavian interior, white walls, light wood, wool textiles, plants, bright natural light' },
  { name: tk('Industriel'), prompt: 'industrial loft interior, exposed brick, black steel, leather, warm lights' },
  { name: tk('Haussmannien'), prompt: 'parisian haussmann apartment interior, mouldings, herringbone parquet, marble fireplace' },
  { name: tk('Bohème'), prompt: 'bohemian interior, rattan, macrame, terracotta, many plants, warm light' },
  { name: tk('Minimaliste'), prompt: 'minimalist interior, white and grey, clean lines, soft shadows' },
  { name: tk('Méditerranéen'), prompt: 'mediterranean interior, lime plaster walls, terracotta tiles, olive wood, sunlight' },
]

export default function Restyle() {
  useLang()
  const name = useStore((s) => s.plan?.name ?? 'crib')
  const [style, setStyle] = useState(STYLES[0])
  const [extra, setExtra] = useState('')
  const [url, setUrl] = useState(aiSettings().comfy)
  const [comfy, setComfy] = useState<boolean | null>(null)
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<{ after: string; before: string } | null>(null)
  const [compare, setCompare] = useState(false)
  useEffect(() => { setComfy(null); const id = setTimeout(() => void comfyModels(url).then((m) => setComfy(!!m)), 300); return () => clearTimeout(id) }, [url])
  useEffect(() => () => { if (result) URL.revokeObjectURL(result.after) }, [result])

  const maps = async () => {
    const { gl, scene, camera } = sceneRef
    if (!gl || !scene || !camera) throw new Error(t('Ouvrez la vue 3D'))
    // three comes with the 3D view: the assistant, which shares this chunk, needs none of it
    const { renderMaps, toPNG } = await import('../three/maps'), m = renderMaps(gl, scene, camera)
    return { ...m, depth: await toPNG(m.depth), edges: await toPNG(m.edges), view: sceneRef.capture?.('image/jpeg', 0.9) ?? '' }
  }
  const act = async (fn: () => Promise<void>) => {
    setBusy(true)
    try { await fn() } catch (e) { useStore.setState({ error: (e as Error).message }) } finally { setBusy(false); setStatus('') }
  }
  const saveMaps = () => act(async () => {
    const m = await maps()
    save(m.depth, `${name}-${stamp()}-depth.png`)
    save(m.edges, `${name}-${stamp()}-edges.png`)
  })
  const restyle = () => act(async () => {
    setStatus(t('rendu des cartes…'))
    const m = await maps()
    const prompt = `${style.prompt}${extra.trim() ? `, ${extra.trim()}` : ''}, photorealistic interior photography, high detail`
    const blob = await comfyRestyle({ depth: m.depth, edges: m.edges }, prompt, m.size, setStatus)
    setResult({ after: URL.createObjectURL(blob), before: m.view })
  })

  return (
    <div className="absolute z-30 top-14 right-3 panel w-[min(340px,92vw)] p-3 space-y-2 shadow-2xl text-xs" role="dialog" aria-label={t('Restyler avec l’IA')}>
      <div className="flex items-center gap-2 font-semibold text-sm"><Palette size={15} />{t('Restyler avec l’IA')}
        <button className="ml-auto text-[var(--muted)]" onClick={() => useStore.setState({ restyleOpen: false })} aria-label={t('Fermer')}><X size={15} /></button></div>
      <div className="text-[var(--muted)]">{t('La profondeur et les contours de cette vue tiennent l’image : les murs, fenêtres et meubles restent où ils sont.')}</div>
      <div className="flex flex-wrap gap-1">
        {STYLES.map((s) => <button key={s.name} className={`btn !py-0.5 !px-2 ${style === s ? 'btn-active' : ''}`} onClick={() => setStyle(s)}>{t(s.name)}</button>)}
      </div>
      <input className="input" value={extra} placeholder={t('détails (en anglais de préférence) : green velvet sofa…')} onChange={(e) => setExtra(e.target.value)} />
      <label className="flex items-center gap-1"><span className="label shrink-0">ComfyUI</span>
        <input className="input" value={url} onChange={(e) => { setUrl(e.target.value); saveAISettings({ comfy: e.target.value }) }} />
        <span className={`w-2 h-2 rounded-full shrink-0 ${comfy ? 'bg-[var(--ok)]' : comfy === false ? 'bg-[var(--danger)]' : 'bg-[var(--muted)]'}`} title={comfy ? t('connecté') : t('hors ligne')} /></label>
      {comfy === false && <div className="text-[var(--muted)]">{t('ComfyUI ne répond pas. Lancez-le avec --enable-cors-header {origin}, ou téléchargez les cartes pour un autre outil.', { origin: location.origin })}</div>}
      <div className="grid grid-cols-2 gap-1">
        <button className="btn btn-primary flex items-center justify-center gap-1" disabled={busy || !comfy} onClick={() => void restyle()}>
          {busy ? <Loader2 size={13} className="animate-spin" /> : <Palette size={13} />}{t('Restyler')}</button>
        <button className="btn flex items-center justify-center gap-1" disabled={busy} onClick={() => void saveMaps()} title={t('profondeur et contours en PNG, pour ControlNet')}><Download size={13} />{t('Cartes')}</button>
      </div>
      {status && <div className="text-[var(--muted)]">{status}</div>}
      {result && (
        <div className="space-y-1">
          <img src={compare ? result.before : result.after} alt={t('Vue restylée')} className="w-full rounded-md select-none"
            onPointerDown={() => setCompare(true)} onPointerUp={() => setCompare(false)} onPointerLeave={() => setCompare(false)} />
          <div className="flex items-center justify-between text-[var(--muted)]">{t('maintenez pour comparer')}
            <a className="btn !py-0.5" href={result.after} download={`${name}-${stamp()}-${t(style.name).toLowerCase()}.png`}>{t('Télécharger')}</a></div>
        </div>
      )}
      <details>
        <summary className="cursor-pointer text-[var(--muted)]">{t('Votre propre workflow ComfyUI')}</summary>
        <textarea className="input mt-1 h-24 font-mono text-[10px]" defaultValue={aiSettings().workflow} spellCheck={false}
          placeholder={t('Collez un workflow au format API ; crib remplace {{prompt}}, {{depth}}, {{edges}} et {{seed}}.')}
          onChange={(e) => saveAISettings({ workflow: e.target.value.trim() })} />
      </details>
    </div>
  )
}
