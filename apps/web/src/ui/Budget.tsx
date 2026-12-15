// What the furniture adds up to, kept in view while furnishing: the total, and room by room.
import { useMemo } from 'react'
import { useStorePick } from '../store/useStore'
import { budget, inventory } from '../lib/inventory'
import { euros } from '../lib/prices'
import { t, useLang } from '../lib/i18n'

export default function Budget() {
  const lang = useLang()
  const { plan, design } = useStorePick('plan', 'design')
  const b = useMemo(() => (plan ? budget(inventory(plan, design)) : null), [plan, design])
  if (!b || !design.items.length) return null
  const top = b.rooms[0]?.[1] || 1
  return (
    <details className="rounded-lg border border-[var(--line)] bg-[var(--panel-2)] px-2 py-1.5 text-xs">
      <summary className="cursor-pointer flex items-center gap-2">
        <span className="label">{t('Budget')}</span>
        <span className="ml-auto font-semibold tabular-nums">{euros(b.total, lang)}</span>
      </summary>
      <div className="mt-2 space-y-1">
        {b.rooms.map(([room, v]) => (
          <div key={room} className="grid grid-cols-[1fr_auto] gap-x-2 items-center">
            <span className="truncate">{room}</span><span className="tabular-nums text-[var(--muted)]">{euros(v, lang)}</span>
            <span className="col-span-2 h-1 rounded bg-[var(--bg)]"><span className="block h-1 rounded bg-[var(--accent)]" style={{ width: `${(100 * v) / top}%` }} /></span>
          </div>
        ))}
        {b.shops.some((s) => s.shop) && <>
          <div className="label pt-2">{t('Par boutique')}</div>
          {b.shops.map((s) => (
            <details key={s.shop}>
              <summary className="cursor-pointer flex items-center gap-2"><span className="truncate">{s.shop || t('Sans lien d’achat')}</span><span className="ml-auto tabular-nums text-[var(--muted)]">{euros(s.total, lang)}</span></summary>
              {s.rows.map((r, i) => (
                <div key={i} className="flex items-center gap-2 pl-3 py-0.5 text-[11px]">
                  <span className="truncate">{r.qty > 1 ? `${r.qty} × ` : ''}{r.link ? <a className="underline" href={r.link} target="_blank" rel="noopener noreferrer">{r.item}</a> : r.item}</span>
                  <span className="ml-auto tabular-nums text-[var(--muted)]">{euros(r.price * r.qty, lang)}</span>
                </div>
              ))}
            </details>
          ))}
        </>}
        <div className="text-[10px] text-[var(--muted)] pt-1">{t('Prix catalogue indicatifs : mettez le vôtre et le lien d’achat dans l’inspecteur du meuble.')}</div>
      </div>
    </details>
  )
}
