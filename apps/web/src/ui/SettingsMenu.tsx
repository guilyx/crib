import { Settings } from 'lucide-react'
import { useStore, useStorePick } from '../store/useStore'
import { setLang, t, tk, useLang } from '../lib/i18n'
import { Popover } from './Popover'

const QUALITY = [['fast', tk('Fluide')], ['balanced', tk('Équilibré')], ['high', tk('Qualité')]] as const

/** Language, render quality and exposure: set once, rarely touched. */
export function SettingsMenu() {
  const lang = useLang()
  const { quality, exposure, autoExposure, set } = useStorePick('quality', 'exposure', 'autoExposure', 'set')
  const ev = Math.log2(exposure)
  return (
    <Popover title={t('Réglages')} button={<Settings size={15} />}>
      {(close) => (
        <div className="space-y-3 text-sm">
          <div className="label">{t('Langue')}</div>
          <div className="flex gap-1">
            {(['fr', 'en'] as const).map((l) => (
              <button key={l} className={`btn flex-1 text-xs ${lang === l ? 'btn-active' : ''}`} onClick={() => setLang(l)}>
                {l === 'fr' ? 'Français' : 'English'}
              </button>
            ))}
          </div>
          <div className="label">{t('Qualité de la vue 3D')}</div>
          <div className="flex gap-1">
            {QUALITY.map(([q, label]) => (
              <button key={q} className={`btn flex-1 text-xs ${quality === q ? 'btn-active' : ''}`}
                onClick={() => { set({ quality: q }); localStorage.setItem('crib:quality', q) }}>{t(label)}</button>
            ))}
          </div>
          <div className="text-[11px] text-[var(--muted)]">{t('« Fluide » pour un portable ou un téléphone, « Qualité » pour une capture.')}</div>
          <label className="block">
            <div className="flex items-center"><span className="label">{t('Exposition')}</span><span className="ml-auto text-xs text-[var(--muted)]">{(ev >= 0 ? '+' : '') + ev.toFixed(1)} EV</span></div>
            <input type="range" min={-1.5} max={1.5} step={0.05} value={ev} className="w-full"
              onChange={(e) => set({ exposure: 2 ** +e.target.value, autoExposure: false })} />
          </label>
          <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={autoExposure} onChange={(e) => set({ autoExposure: e.target.checked })} />{t('Exposition automatique')}</label>
          <button className="btn w-full text-xs" onClick={() => { close(); useStore.setState({ shortcutsOpen: true }) }}>
            {t('Raccourcis clavier')} <kbd className="ml-1 text-[10px] text-[var(--muted)]">?</kbd>
          </button>
          <div className="text-[10px] text-[var(--muted)] text-center">{t('Vos projets restent sur cette machine.')}</div>
        </div>
      )}
    </Popover>
  )
}
