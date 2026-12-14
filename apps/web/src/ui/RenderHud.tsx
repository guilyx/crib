import { useEffect, useRef, useState } from 'react'
import { Aperture, Download, X } from 'lucide-react'
import { sceneRef, useStore, useStorePick } from '../store/useStore'
import { t, useLang } from '../lib/i18n'

/** Progress + controls shown while the path tracer converges. */
export function RenderHud() {
  useLang()
  const { renderMode, renderProgress, renderBusy, renderSamples, exposure } = useStorePick('renderMode', 'renderProgress', 'renderBusy', 'renderSamples', 'exposure')
  const [saved, setSaved] = useState(false)
  useEffect(() => { setSaved(false) }, [renderMode])
  // time left, from how fast this machine is actually tracing (a laptop GPU and an integrated one
  // differ by an order of magnitude, so a fixed estimate is wrong for most people)
  const started = useRef(0)
  const [left, setLeft] = useState<number | null>(null)
  useEffect(() => {
    if (renderProgress < 0.01) { started.current = performance.now(); setLeft(null) }
    else if (renderProgress < 1) setLeft(((performance.now() - started.current) / renderProgress) * (1 - renderProgress) / 1000)
  }, [renderProgress])
  if (!renderMode) return null
  const pct = Math.round(renderProgress * 100)
  const eta = left == null || pct >= 100 ? '' : ` · ≈ ${left >= 90 ? `${Math.round(left / 60)} min` : `${Math.max(1, Math.round(left))} s`}`

  const savePng = async () => {
    // drawn and read in one go: between frames, and once the render has converged, the canvas reads blank
    const url = sceneRef.capture?.('image/png')
    if (!url) return
    const a = document.createElement('a')
    a.href = URL.createObjectURL(await (await fetch(url)).blob())
    a.download = `crib-render-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.png`
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 5000)
    setSaved(true)
  }

  return (
    <div className="absolute z-30 bottom-4 left-1/2 -translate-x-1/2 panel px-3 py-2 text-xs">
      <div className="text-[var(--muted)] mb-1.5">{t('Image photoréaliste de cette vue, calculée une seule fois. Laissez-la finir, puis enregistrez-la.')}</div>
      <div className="flex items-center gap-3">
      <Aperture size={15} className="text-[var(--accent)]" />
      <div className="w-52">
        <div className="flex justify-between mb-1">
          <span>{renderBusy ? t('préparation de la scène…') : pct >= 100 ? t('rendu terminé') : t('rendu en cours') + eta}</span>
          <span className="text-[var(--muted)] tabular-nums">{pct}%</span>
        </div>
        <div className="h-1.5 rounded bg-[var(--line)] overflow-hidden">
          <div className="h-full bg-[var(--accent)] transition-[width] duration-200" style={{ width: `${pct}%` }} />
        </div>
      </div>
      <label className="flex items-center gap-1 text-[var(--muted)]" title={t('Exposition')}>
        EV
        <input type="range" min={-2} max={2} step={0.1} value={Math.log2(exposure)} className="w-20"
          onChange={(e) => useStore.setState({ exposure: 2 ** Number(e.target.value), autoExposure: false })} />
      </label>
      <select className="input !w-auto !py-0.5" value={renderSamples}
        onChange={(e) => {
          // another quality is another render of the same view: start it, rather than leave the mode
          useStore.setState({ renderSamples: Number(e.target.value), renderMode: false })
          setTimeout(() => useStore.setState({ renderMode: true }), 60)
        }}>
        <option value={150}>{t('aperçu rapide')}</option>
        <option value={500}>{t('qualité standard')}</option>
        <option value={1500}>{t('qualité fine (3× plus long)')}</option>
      </select>
      <button className="btn !px-2" onClick={savePng} title={t('Enregistrer en PNG')}><Download size={14} />{saved ? ' ✓' : ''}</button>
      <button className="btn !px-2" onClick={() => useStore.setState({ renderMode: false })} title={t('Quitter le rendu')}><X size={14} /></button>
      </div>
    </div>
  )
}
