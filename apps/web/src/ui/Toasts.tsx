import { useEffect } from 'react'
import { AlertTriangle, X } from 'lucide-react'
import { useStore } from '../store/useStore'
import { t, useLang } from '../lib/i18n'

/** Errors as a toast at the bottom right: visible, out of the way, closed by hand or after 8 s. */
export function Toasts() {
  useLang()
  const error = useStore((s) => s.error)
  useEffect(() => {
    if (!error) return
    const timer = setTimeout(() => { if (useStore.getState().error === error) useStore.setState({ error: null }) }, 8000)
    return () => clearTimeout(timer)
  }, [error])
  if (!error) return null
  return (
    <div className="absolute z-50 bottom-4 right-4 left-4 sm:left-auto sm:max-w-sm" role="alert">
      <div className="panel flex items-start gap-2 px-3 py-2.5 text-sm shadow-2xl border-[color-mix(in_srgb,var(--danger)_50%,var(--line))]">
        <AlertTriangle size={16} className="text-[var(--danger)] shrink-0 mt-0.5" />
        <div className="flex-1 break-words">{error}</div>
        <button className="text-[var(--muted)] hover:text-[var(--text)]" onClick={() => useStore.setState({ error: null })} aria-label={t('Fermer')}><X size={15} /></button>
      </div>
    </div>
  )
}
