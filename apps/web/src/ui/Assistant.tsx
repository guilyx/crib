// The command bar: say what you want in your own words. "/" or Ctrl+K opens it; Enter does it.
import { useEffect, useState } from 'react'
import { Loader2, Sparkles } from 'lucide-react'
import { ollamaModels } from '../lib/ai'
import { run, understand } from '../lib/assistant'
import { t, tk, useLang } from '../lib/i18n'
import { useStore } from '../store/useStore'

const EXAMPLES = [tk('canapé 2 m face à la fenêtre'), tk('meuble la chambre'), tk('4 chaises dans la cuisine'), tk('style loft'), tk('vue plan'), tk('exporte en PDF')]

export default function Assistant() {
  useLang()
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [log, setLog] = useState<{ q: string; a: string }[]>([])
  const [model, setModel] = useState<boolean | null>(null)
  useEffect(() => { void ollamaModels().then((m) => setModel(!!m?.length)) }, [])
  const close = () => useStore.setState({ assistantOpen: false })

  const send = async (q = text.trim()) => {
    if (!q || busy) return
    setBusy(true)
    try {
      const c = await understand(q)
      const a = c ? (await run(c)) || t('C’est fait.') : t('Je n’ai pas compris. Essayez « {ex} ».', { ex: t(EXAMPLES[0]) })
      setLog((l) => [...l.slice(-3), { q, a }])
      setText('')
    } catch (e) {
      setLog((l) => [...l.slice(-3), { q, a: (e as Error).message }])
    } finally { setBusy(false) }
  }

  return (
    <div className="absolute inset-0 z-40 flex items-start justify-center pt-[12vh] bg-black/30" onMouseDown={(e) => { if (e.target === e.currentTarget) close() }}>
      <div className="panel w-[min(560px,92vw)] p-3 shadow-2xl space-y-2" role="dialog" aria-label={t('Assistant')}>
        <div className="flex items-center gap-2">
          {busy ? <Loader2 size={16} className="animate-spin text-[var(--accent)]" /> : <Sparkles size={16} className="text-[var(--accent)]" />}
          <input autoFocus className="input flex-1" value={text} placeholder={t('Que voulez-vous faire ?')} aria-label={t('Que voulez-vous faire ?')}
            onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') void send(); if (e.key === 'Escape') close() }} />
        </div>
        {log.map((l, i) => (
          <div key={i} className="text-xs"><span className="text-[var(--muted)]">{l.q} → </span>{l.a}</div>
        ))}
        <div className="flex flex-wrap gap-1">
          {EXAMPLES.map((ex) => <button key={ex} className="btn !py-0.5 !px-2 text-[11px]" onClick={() => void send(t(ex))}>{t(ex)}</button>)}
        </div>
        <div className="text-[11px] text-[var(--muted)]">
          {model ? t('Les phrases plus libres passent par votre IA locale (Ollama).') : t('Avec Ollama sur cet ordinateur, l’assistant comprend aussi les phrases plus libres.')}
        </div>
      </div>
    </div>
  )
}
