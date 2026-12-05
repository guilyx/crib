import { useState } from 'react'
import { Compass, FilePlus2, ImagePlus, Keyboard, X } from 'lucide-react'
import { useStore, useStorePick } from '../store/useStore'
import { t, useLang } from '../lib/i18n'

/**
 * First run. Three ways in: trace an existing plan, draw from scratch, or look around the demo
 * house. Shown whenever no project is open, and offered again from the projects dialog.
 */
export function Welcome() {
  useLang()
  const { houses, createProject, loadHouse } = useStorePick('houses', 'createProject', 'loadHouse')
  const [busy, setBusy] = useState('')
  const demo = houses.find((h) => h.id === 'lrsy') ?? houses[0]

  const start = async (kind: 'trace' | 'blank') => {
    setBusy(kind)
    try {
      await createProject(kind === 'trace' ? 'Mon logement' : 'Nouveau projet')
      useStore.setState({ mode: 'plan', tool: kind === 'blank' ? 'room' : 'select', panelOpen: true, panelTab: 'rooms' })
    } finally { setBusy('') }
  }

  return (
    <div className="absolute inset-0 z-30 grid place-items-center bg-[var(--bg)] p-6">
      <div className="max-w-2xl w-full space-y-6">
        <div>
          <div className="text-4xl font-extrabold tracking-widest text-[var(--accent)]">CRIB</div>
          <div className="text-[var(--muted)] mt-1">{t('Votre logement en 3D : dessinez-le, aménagez-le, rendez-le photoréaliste — en local, sur votre machine.')}</div>
        </div>
        <div className="grid sm:grid-cols-3 gap-3">
          <button className="panel p-4 text-left hover:border-[var(--accent)] transition" disabled={!!busy} onClick={() => void start('trace')}>
            <ImagePlus size={20} className="text-[var(--accent)]" />
            <div className="font-semibold mt-2">{t('Partir d’un plan')}</div>
            <div className="text-xs text-[var(--muted)] mt-1">{t('Importez le plan de l’agence ou de l’architecte, calez l’échelle, dessinez par-dessus.')}</div>
          </button>
          <button className="panel p-4 text-left hover:border-[var(--accent)] transition" disabled={!!busy} onClick={() => void start('blank')}>
            <FilePlus2 size={20} className="text-[var(--accent)]" />
            <div className="font-semibold mt-2">{t('Partir de zéro')}</div>
            <div className="text-xs text-[var(--muted)] mt-1">{t('Tracez les pièces à la souris, en mètres, sur une grille de 5 cm.')}</div>
          </button>
          <button className="panel p-4 text-left hover:border-[var(--accent)] transition" disabled={!demo} onClick={() => demo && void loadHouse(demo.id)}>
            <Compass size={20} className="text-[var(--accent)]" />
            <div className="font-semibold mt-2">{t('Visiter la démo')}</div>
            <div className="text-xs text-[var(--muted)] mt-1">{demo ? `Ouvrir « ${demo.name} » et se promener dedans.` : 'Aucun projet existant.'}</div>
          </button>
        </div>
        <div className="text-xs text-[var(--muted)] flex items-center gap-2">
          <Keyboard size={14} />{t('P pièce · W mur · O ouverture · G/R/S déplacer, tourner, redimensionner · M mesurer · Ctrl+Z annuler')}
        </div>
      </div>
    </div>
  )
}

/** Steps shown over an empty project so the first minute is obvious. */
export function EmptyHint() {
  useLang()
  const { plan, mode, setTool, tool } = useStorePick('plan', 'mode', 'setTool', 'tool')
  const [closed, setClosed] = useState(false)
  const empty = plan?.levels.every((l) => !l.rooms.length)
  if (!empty || closed || mode === 'capture') return null
  return (
    <div className="absolute z-20 left-1/2 -translate-x-1/2 bottom-6 panel px-4 py-3 text-xs max-w-lg">
      <button className="absolute top-1 right-1 text-[var(--muted)]" onClick={() => setClosed(true)}><X size={13} /></button>
      <div className="font-semibold mb-1">{t('Ce projet est vide — trois étapes :')}</div>
      <ol className="space-y-1 text-[var(--muted)]">
        <li><b className="text-[var(--text)]">1.</b> {t('(optionnel) Importez une image de plan dans le panneau, puis « Calibrer l’échelle ».')}</li>
        <li><b className="text-[var(--text)]">2.</b> {t('Outil')} <button className={`btn !py-0 !px-1 ${tool === 'room' ? 'btn-active' : ''}`} onClick={() => { setTool('room'); useStore.setState({ mode: 'plan' }) }}>{t('Pièce')}</button>{t(': glissez un rectangle par pièce (les murs suivent).')}</li>
        <li><b className="text-[var(--text)]">3.</b> {t('Passez en')} <b className="text-[var(--text)]">{t('Design')}</b> {t('pour meubler, puis')} <b className="text-[var(--text)]">{t('Rendu')}</b> {t('pour une image photoréaliste.')}</li>
      </ol>
    </div>
  )
}
