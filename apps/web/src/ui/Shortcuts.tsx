import { X } from 'lucide-react'
import { useStore } from '../store/useStore'
import { t, tk, useLang } from '../lib/i18n'

const GROUPS: { title: string; keys: [string, string][] }[] = [
  { title: tk('Modes'), keys: [['1', tk('Visite')], ['2', tk('Design')], ['3', tk('Plan')], ['4', tk('Capture')]] },
  { title: tk('Dessiner'), keys: [['P', tk('Pièce : glissez un rectangle')], ['W', tk('Mur : cliquez deux points')], ['O', tk('Ouverture : cliquez sur un mur')], ['E', tk('Escalier : glissez la volée')], ['M', tk('Mesurer')], ['V', tk('Sélection')]] },
  { title: tk('Meubles'), keys: [['G', tk('Déplacer')], ['R', tk('Tourner')], ['S', tk('Échelle')], ['Ctrl D', tk('Dupliquer')], ['Ctrl C / Ctrl V', tk('Copier / coller')], [tk('Suppr'), tk('Supprimer')], [tk('Maj') + ' ' + tk('clic'), tk('Sélection multiple')], ['Ctrl A', tk('Tout sélectionner')], ['← ↑ → ↓', tk('Décaler de 5 cm (Maj 50 cm, Alt 1 cm)')], ['[ / ]', tk('Tourner de 15° (Maj 90°)')]] },
  { title: tk('Visite'), keys: [['W A S D / Z Q S D', tk('Marcher')], [tk('Maj'), tk('Courir')], ['F', tk('Vol libre (E/Q monter, descendre)')], [tk('Échap'), tk('Libérer la souris')]] },
  { title: tk('Projet'), keys: [['Ctrl Z', tk('Annuler l’action')], ['Ctrl Y / Ctrl Maj Z', tk('Rétablir')], ['Ctrl S', tk('Enregistrer')], ['?', tk('Cette aide')]] },
]

/** Every shortcut on one sheet. Opens with "?" or from the settings menu. */
export function Shortcuts() {
  useLang()
  const open = useStore((s) => s.shortcutsOpen)
  if (!open) return null
  const close = () => useStore.setState({ shortcutsOpen: false })
  return (
    <div className="absolute inset-0 z-50 grid place-items-center bg-black/60 p-4" onPointerDown={close}>
      <div className="panel w-full max-w-2xl p-5 max-h-[85vh] overflow-auto scroll" onPointerDown={(e) => e.stopPropagation()} role="dialog" aria-label={t('Raccourcis clavier')}>
        <div className="flex items-center mb-4">
          <h2 className="display text-2xl">{t('Raccourcis clavier')}</h2>
          <button className="ml-auto text-[var(--muted)] hover:text-[var(--text)]" onClick={close} aria-label={t('Fermer')}><X size={18} /></button>
        </div>
        <div className="grid sm:grid-cols-2 gap-x-8 gap-y-5">
          {GROUPS.map((g) => (
            <div key={g.title}>
              <div className="label mb-1.5">{t(g.title)}</div>
              {g.keys.map(([k, what]) => (
                <div key={k + what} className="flex items-center gap-3 py-1 text-sm border-b border-[var(--line)]/50 last:border-0">
                  <span className="text-[var(--muted)] flex-1">{t(what)}</span>
                  <span className="flex gap-1">{k.split(' ').map((part, i) => part === '/' ? <span key={i} className="text-[var(--muted)] text-xs">/</span>
                    : <kbd key={i} className="min-w-6 text-center px-1.5 py-0.5 rounded-md border border-[var(--line)] bg-[var(--panel-2)] text-xs font-medium">{t(part)}</kbd>)}</span>
                </div>
              ))}
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
