import { Eye } from 'lucide-react'
import { useStorePick } from '../store/useStore'
import { t, tk, useLang } from '../lib/i18n'
import { Popover } from './Popover'

/** What the 3D view shows: how the walls stand, ceilings, roof, terrain, and the lights. */
export function ViewMenu() {
  useLang()
  const { showCeilings, showRoof, showExterior, xray, wallView, mode, lights, set } = useStorePick('showCeilings', 'showRoof', 'showExterior', 'xray', 'wallView', 'mode', 'lights', 'set')
  const walls = (v: typeof wallView) => { localStorage.setItem('crib:walls', v); set({ wallView: v }) }
  const check = (label: string, value: boolean, key: 'showCeilings' | 'showRoof' | 'showExterior' | 'xray') => (
    <label className="flex items-center gap-2 py-0.5"><input type="checkbox" checked={value} onChange={(e) => set({ [key]: e.target.checked })} />{t(label)}</label>
  )
  return (
    <Popover title={t('Affichage')} button={<><Eye size={15} /><span className="hidden xl:inline">{t('Affichage')}</span></>}>
      {() => (
        <div className="space-y-3 text-sm">
          {mode === 'design' && <>
            <div className="label">{t('Murs')}</div>
            <div className="flex gap-1">
              {(['up', 'cut', 'down'] as const).map((v) => (
                <button key={v} className={`btn flex-1 text-xs ${wallView === v ? 'btn-active' : ''}`} onClick={() => walls(v)}
                  title={v === 'up' ? t('Tous les murs debout') : v === 'cut' ? t('Les murs devant vous s’abaissent, ceux du fond restent') : t('Tous les murs abaissés')}>
                  {v === 'up' ? t('entiers') : v === 'cut' ? t('en coupe') : t('abaissés')}
                </button>
              ))}
            </div>
          </>}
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
        </div>
      )}
    </Popover>
  )
}
