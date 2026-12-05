import { Eye } from 'lucide-react'
import { useStorePick } from '../store/useStore'
import { t, tk, useLang } from '../lib/i18n'
import { Popover } from './Popover'

/** What the 3D view shows: ceilings, roof, terrain, see-through walls, the lights and the sun. */
export function ViewMenu() {
  useLang()
  const { showCeilings, showRoof, showExterior, xray, sun, lights, set } = useStorePick('showCeilings', 'showRoof', 'showExterior', 'xray', 'sun', 'lights', 'set')
  const hour = Math.round(6 + sun * 14) // the sun slider runs from dawn to dusk
  const check = (label: string, value: boolean, key: 'showCeilings' | 'showRoof' | 'showExterior' | 'xray') => (
    <label className="flex items-center gap-2 py-0.5"><input type="checkbox" checked={value} onChange={(e) => set({ [key]: e.target.checked })} />{t(label)}</label>
  )
  return (
    <Popover title={t('Affichage')} button={<><Eye size={15} /><span className="hidden xl:inline">{t('Affichage')}</span></>}>
      {() => (
        <div className="space-y-3 text-sm">
          <div className="label">{t('Afficher')}</div>
          <div className="grid grid-cols-2 gap-x-3">
            {check(tk('Plafonds'), showCeilings, 'showCeilings')}
            {check(tk('Toiture'), showRoof, 'showRoof')}
            {check(tk('Terrain'), showExterior, 'showExterior')}
            {check(tk('Murs transparents'), xray, 'xray')}
          </div>
          <div className="label">{t('Lumières')}</div>
          <div className="flex gap-1">
            {(['auto', 'on', 'off'] as const).map((l) => (
              <button key={l} className={`btn flex-1 text-xs ${lights === l ? 'btn-active' : ''}`} onClick={() => set({ lights: l })}>
                {l === 'auto' ? t('auto') : l === 'on' ? t('allumées') : t('éteintes')}
              </button>
            ))}
          </div>
          <label className="block">
            <div className="flex items-center"><span className="label">{t('Soleil')}</span><span className="ml-auto text-xs text-[var(--muted)]">{hour} h</span></div>
            <input type="range" min={0.05} max={0.95} step={0.01} value={sun} onChange={(e) => set({ sun: +e.target.value })} className="w-full" />
          </label>
        </div>
      )}
    </Popover>
  )
}
