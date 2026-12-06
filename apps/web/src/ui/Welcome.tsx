import { useState } from 'react'
import { Compass, FilePlus2, ImagePlus, Keyboard, X } from 'lucide-react'
import { useStore, useStorePick } from '../store/useStore'
import { t, useLang } from '../lib/i18n'
import { Logo } from './Logo'

/**
 * First run. Three ways in: trace an existing plan, draw from scratch, or look around the demo
 * house. Shown whenever no project is open, and offered again from the projects dialog.
 */
export function Welcome() {
  useLang()
  const { houses, createProject, createSample, loadHouse } = useStorePick('houses', 'createProject', 'createSample', 'loadHouse')
  const [busy, setBusy] = useState('')
  const demo = houses.find((h) => h.id === 'lrsy') ?? houses[0]
  const visit = async () => {
    setBusy('demo')
    try {
      if (demo) await loadHouse(demo.id)
      else {
        const asked = useStore.getState().mode
        await createSample()
        // a mode picked while the sample was being built is the user's choice: keep it
        if (useStore.getState().mode === asked) useStore.getState().setMode('design')
      }
    } catch (e) { useStore.setState({ error: (e as Error).message }) } finally { setBusy('') }
  }

  const start = async (kind: 'trace' | 'blank') => {
    setBusy(kind)
    try {
      await createProject(kind === 'trace' ? t('Mon logement') : t('Nouveau projet'))
      useStore.setState({ mode: 'plan', tool: kind === 'blank' ? 'room' : 'select', panelOpen: true, panelTab: 'rooms' })
    } finally { setBusy('') }
  }

  const card = 'panel p-4 text-left hover:border-[var(--accent)] hover:-translate-y-0.5 transition disabled:opacity-50 disabled:hover:translate-y-0'
  return (
    <div className="absolute inset-0 z-30 overflow-auto bg-[var(--bg)] blueprint-grid">
      {/* lamp light: a warm glow behind the headline */}
      <div className="pointer-events-none absolute -top-40 left-1/2 -translate-x-1/2 w-[900px] h-[600px] rounded-full opacity-25 blur-3xl"
        style={{ background: 'radial-gradient(closest-side, var(--lamp), transparent)' }} />
      <div className="relative min-h-full grid place-items-center p-6">
        <div className="max-w-3xl w-full space-y-8">
          <div className="space-y-5">
            <Logo size={34} className="text-[var(--paper)]" />
            <h1 className="display text-[2.5rem] sm:text-6xl">
              {t('Dessinez votre logement.')}<br />{t('Meublez-le.')}<br />
              <span className="text-[var(--accent)]">{t('Promenez-vous dedans.')}</span>
            </h1>
            <p className="text-base sm:text-lg text-[var(--muted)] max-w-xl">{t('Plans, meubles et rendus photoréalistes, dans votre navigateur. Sans compte, sans cloud.')}</p>
          </div>
          <div className="grid sm:grid-cols-3 gap-3">
            <button className={card} disabled={!!busy} onClick={() => void start('trace')}>
              <ImagePlus size={20} className="text-[var(--accent)]" />
              <div className="font-semibold mt-2">{t('Partir d’un plan')}</div>
              <div className="text-xs text-[var(--muted)] mt-1">{t('Importez le plan de l’agence ou de l’architecte, calez l’échelle, dessinez par-dessus.')}</div>
            </button>
            <button className={card} disabled={!!busy} onClick={() => void start('blank')}>
              <FilePlus2 size={20} className="text-[var(--accent)]" />
              <div className="font-semibold mt-2">{t('Partir de zéro')}</div>
              <div className="text-xs text-[var(--muted)] mt-1">{t('Tracez les pièces à la souris, en mètres, sur une grille de 5 cm.')}</div>
            </button>
            <button className={card} disabled={!!busy} onClick={() => void visit()}>
              <Compass size={20} className="text-[var(--accent-2)]" />
              <div className="font-semibold mt-2">{t('Visiter la démo')}</div>
              <div className="text-xs text-[var(--muted)] mt-1">{demo ? t('Ouvrir « {name} » et s’y promener.', { name: demo.name }) : t('Une petite maison meublée, prête à visiter.')}</div>
            </button>
          </div>
          <div className="text-xs text-[var(--muted)] flex items-center gap-2">
            <Keyboard size={14} />{t('P pièce · W mur · O ouverture · G/R/S déplacer, tourner, redimensionner · M mesurer · Ctrl+Z annuler')}
          </div>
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
    <div className="absolute z-20 left-1/2 -translate-x-1/2 top-16 panel px-4 py-3 text-xs max-w-lg w-[calc(100%-16px)] sm:w-auto">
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
