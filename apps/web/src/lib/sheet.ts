// The project sheet: every level's plan, a view of the house, and the furniture with what it costs,
// as one page to print or save as PDF for a partner, a landlord or a contractor.
import { toSVG } from './cad'
import { polyArea } from './geometry'
import { getLang, t } from './i18n'
import { budget, inventory } from './inventory'
import { euros } from './prices'
import type { Design, HousePlan } from './types'

// links come from the user or an imported file: only web addresses become links, never javascript:
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&${({ '&': 'amp', '<': 'lt', '>': 'gt', '"': 'quot' } as const)[c as '&']};`)

export function sheetHTML(plan: HousePlan, design: Design, opts: { view?: string; date?: Date } = {}): string {
  const lang = getLang()
  const money = (n: number) => euros(n, lang)
  const area = (l: HousePlan['levels'][number]) => l.rooms.filter((r) => r.type !== 'outdoor').reduce((a, r) => a + polyArea(r.polygon), 0)
  const total = plan.levels.reduce((a, l) => a + area(l), 0)
  const rows = inventory(plan, design)
  const cost = budget(rows)
  const date = (opts.date ?? new Date()).toLocaleDateString(lang === 'fr' ? 'fr-FR' : 'en-GB', { day: 'numeric', month: 'long', year: 'numeric' })
  const levels = plan.levels.filter((l) => l.walls.length || l.rooms.length).map((l) => `
    <section class="level"><h2>${esc(l.name)} <small>${t('{n} pièces · {area} m²', { n: l.rooms.length, area: area(l).toFixed(0) })}</small></h2>${toSVG(plan, design, l.id)}</section>`)
  const table = rows.length ? `
    <section class="list"><h2>${t('Meubles')} <small>${t('{n} pièces de mobilier', { n: rows.reduce((a, r) => a + r.qty, 0) })}</small></h2>
    <table><thead><tr><th>${t('Pièce')}</th><th>${t('Meuble')}</th><th class="n">${t('Qté')}</th><th class="n">${t('L × P × H (cm)')}</th>${cost.total ? `<th class="n">${t('Prix')}</th>` : ''}</tr></thead><tbody>
    ${rows.map((r) => `<tr><td>${esc(r.room)}</td><td>${/^https?:\/\//i.test(r.link) ? `<a href="${esc(r.link)}">${esc(r.item)}</a>` : esc(r.item)}</td><td class="n">${r.qty}</td><td class="n">${[r.width, r.depth, r.height].map((v) => Math.round(v * 100)).join(' × ')}</td>${cost.total ? `<td class="n">${r.price ? money(r.price * r.qty) : '—'}</td>` : ''}</tr>`).join('')}
    </tbody>${cost.total ? `<tfoot><tr><td colspan="4">${t('Total estimé')}</td><td class="n">${money(cost.total)}</td></tr></tfoot>` : ''}</table></section>` : ''
  return `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><title>${esc(plan.name)}</title><style>
  @page { size: A4; margin: 12mm }
  * { box-sizing: border-box }
  body { font: 10pt/1.4 Inter, system-ui, sans-serif; color: #1d1f24; margin: 0 }
  header { display: flex; justify-content: space-between; align-items: baseline; border-bottom: 2px solid #1d1f24; padding-bottom: 4mm; margin-bottom: 6mm }
  h1 { font-size: 20pt; margin: 0 } h2 { font-size: 12pt; margin: 0 0 3mm } small { font-weight: 400; color: #6b6f78 }
  .facts { color: #6b6f78; text-align: right }
  .view { width: 100%; max-height: 110mm; object-fit: cover; border-radius: 2mm; margin-bottom: 6mm }
  section { break-inside: avoid; margin-bottom: 8mm } .level .title { display: none } .level svg { width: 100%; height: auto; max-height: 220mm }
  table { width: 100%; border-collapse: collapse } th, td { padding: 1.2mm 2mm; border-bottom: 0.3mm solid #e3e4e8; text-align: left }
  th { font-weight: 600; color: #6b6f78 } .n { text-align: right; white-space: nowrap } tfoot td { font-weight: 700; border: 0 }
  a { color: inherit } footer { color: #9a9ea8; font-size: 8pt; margin-top: 6mm }
</style></head><body>
  <header><h1>${esc(plan.name)}</h1><div class="facts">${plan.levels.length > 1 ? t('{n} niveaux · {area} m² habitables', { n: plan.levels.length, area: total.toFixed(0) }) : t('{area} m² habitables', { area: total.toFixed(0) })}<br>${date}</div></header>
  ${opts.view ? `<img class="view" src="${opts.view}" alt="">` : ''}
  ${levels.join('')}${table}
  <footer>${t('Plans à l’échelle 1:50 en SVG ; cotes en mètres. Prix indicatifs.')} · crib</footer>
</body></html>`
}
