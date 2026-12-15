import { useMemo } from 'react'
import { Moon, Pause, Play, Sun } from 'lucide-react'
import { useStore, useStorePick } from '../store/useStore'
import { t, useLang } from '../lib/i18n'
import { DEFAULT_SITE, daylight, roomSun } from '../lib/sun'
import { effectiveLevel } from '../lib/structure'
import { Popover } from './Popover'

const clock = (day: number) => {
  const m = Math.round(day * 1440) % 1440
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
}
const BEARINGS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW']

/** The day: what time it is, the season, how clear the sky is, which way the home faces, and the
 *  hours of direct sun each room gets out of it. */
export function SunMenu() {
  const lang = useLang()
  const { sun, month, sunshine, playing, set, setSite } = useStorePick('sun', 'month', 'sunshine', 'playing', 'set', 'setSite')
  const monthName = new Date(2001, month - 1, 15).toLocaleString(lang, { month: 'long' })
  const site = useStore((s) => s.design.site) ?? DEFAULT_SITE
  const plan = useStore((s) => s.plan)
  const levelId = useStore((s) => s.levelId)
  const design = useStore((s) => s.design)
  const rooms = useMemo(() => {
    if (!plan?.levels.some((l) => l.id === levelId)) return []
    const lv = effectiveLevel(plan, design, levelId)
    const names = new Map(plan.levels.find((l) => l.id === levelId)!.rooms.map((r) => [r.id, design.rooms[r.id]?.name ?? r.name]))
    return roomSun({ ...lv, rooms: plan.levels.find((l) => l.id === levelId)!.rooms }, month, site)
      .map((r) => ({ ...r, name: names.get(r.room) ?? r.room })).sort((a, b) => b.hours - a.hours)
  }, [plan, design, levelId, month, site])
  const night = daylight(sun, month, site) < 0.2
  return (
    <Popover title={t('Soleil')} active={playing} width={300}
      button={<>{night ? <Moon size={15} /> : <Sun size={15} />}<span className="tabular-nums text-xs">{clock(sun)}</span></>}>
      {() => (
        <div className="space-y-3 text-sm">
          <div className="flex items-center gap-2">
            <button className={`btn !px-2 ${playing ? 'btn-active' : ''}`} title={t('Dérouler la journée')} aria-label={t('Dérouler la journée')}
              onClick={() => set({ playing: !playing })}>{playing ? <Pause size={15} /> : <Play size={15} />}</button>
            <input type="range" min={0} max={0.999} step={1 / 288} value={sun} aria-label={t('Heure')}
              onChange={(e) => set({ sun: +e.target.value, playing: false })} className="w-full" />
            <span className="w-11 text-right text-xs tabular-nums text-[var(--muted)]">{clock(sun)}</span>
          </div>
          <label className="block">
            <div className="flex items-center"><span className="label">{t('Mois')}</span><span className="ml-auto text-xs text-[var(--muted)]">{monthName}</span></div>
            <input type="range" min={1} max={12} step={1} value={month} onChange={(e) => set({ month: +e.target.value })} className="w-full" />
          </label>
          <label className="block">
            <div className="flex items-center"><span className="label">{t('Ensoleillement')}</span><span className="ml-auto text-xs text-[var(--muted)]">{sunshine < 0.25 ? t('couvert') : sunshine < 0.75 ? t('voilé') : t('ciel dégagé')}</span></div>
            <input type="range" min={0} max={1} step={0.05} value={sunshine} onChange={(e) => set({ sunshine: +e.target.value })} className="w-full" />
          </label>
          <label className="block">
            <div className="flex items-center"><span className="label">{t('Le haut du plan regarde vers')}</span>
              <span className="ml-auto text-xs text-[var(--muted)]">{BEARINGS[Math.round(site.north / 45) % 8]} · {Math.round(site.north)}°</span></div>
            <input type="range" min={0} max={345} step={15} value={site.north} onChange={(e) => setSite({ north: +e.target.value })} className="w-full" />
          </label>
          <label className="flex items-center gap-2">
            <span className="label">{t('Latitude')}</span>
            <input type="number" min={-65} max={65} step={1} value={site.latitude} className="input ml-auto w-20 text-right"
              onChange={(e) => setSite({ latitude: Math.max(-65, Math.min(65, +e.target.value || 0)) })} />
          </label>
          <div>
            <div className="label">{t('Soleil direct par pièce')} · {monthName}</div>
            {rooms.length ? rooms.map((r) => (
              <div key={r.room} className="flex items-center gap-2 py-0.5 text-xs">
                <span className="truncate">{r.name}</span>
                <span className="ml-auto tabular-nums text-[var(--muted)]">{clock(r.from)}–{clock(r.to)}</span>
                <span className="w-10 text-right tabular-nums">{r.hours.toFixed(1)} h</span>
              </div>
            )) : <div className="text-xs text-[var(--muted)]">{t('Aucune fenêtre ne reçoit le soleil.')}</div>}
            <div className="mt-1 text-[11px] text-[var(--muted)]">{t('Sans compter ce qui fait de l’ombre dehors (immeuble voisin, balcon).')}</div>
          </div>
        </div>
      )}
    </Popover>
  )
}
