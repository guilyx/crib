import { useEffect, useMemo, useState } from 'react'
import { Check, Copy, Link2, Share2, Smartphone } from 'lucide-react'
import { api, backendKind } from '../lib/api'
import { qrMatrix } from '../lib/qr'
import { t, useLang } from '../lib/i18n'
import { useStore, useStorePick } from '../store/useStore'
import { shareUrl } from '../lib/share'
import { Popover } from './Popover'

/** A QR code, drawn as one SVG path, with the quiet zone scanners need. */
export function QRCode({ text, size = 180 }: { text: string; size?: number }) {
  const m = useMemo(() => qrMatrix(text), [text])
  const n = m.length + 8
  let d = ''
  m.forEach((row, y) => row.forEach((dark, x) => { if (dark) d += `M${x + 4} ${y + 4}h1v1h-1z` }))
  return (
    <svg viewBox={`0 0 ${n} ${n}`} width={size} height={size} shapeRendering="crispEdges" role="img" aria-label={text} className="rounded-lg">
      <rect width={n} height={n} fill="#fff" /><path d={d} fill="#0F1115" />
    </svg>
  )
}

const LOOPBACK = new Set(['localhost', '127.0.0.1', '::1', '[::1]'])

/** "Open on your phone": the same project, straight into the walk-through, on any phone on the Wi-Fi. */
export function PhoneMenu() {
  useLang()
  useStorePick('houseId') // the backend is known once a project is open
  // projects kept in this browser cannot be reached from a phone: a share link carries a copy
  const server = backendKind() === 'server'
  return (
    <Popover title={server ? t('Ouvrir sur un téléphone') : t('Partager')} width={264} button={server ? <Smartphone size={15} /> : <Share2 size={15} />}>
      {() => <div className="space-y-3">{server && <PhoneLink />}<ShareLink /></div>}
    </Popover>
  )
}

/** A link that carries a copy of the whole project, for a partner, a contractor or another device. */
function ShareLink() {
  const [state, setState] = useState<'' | 'busy' | 'copied' | 'shared'>('')
  const share = async () => {
    const { plan, design } = useStore.getState()
    if (!plan) return
    setState('busy')
    try {
      const url = await shareUrl({ plan, design })
      // phones get the system share sheet (Messages, WhatsApp, mail…); desktops the clipboard
      if (navigator.share && matchMedia('(pointer: coarse)').matches) { await navigator.share({ title: plan.name, url }); setState('shared') }
      else { await navigator.clipboard.writeText(url); setState('copied') }
    } catch (e) {
      if ((e as Error).name !== 'AbortError') useStore.setState({ error: (e as Error).message })
      setState('')
    }
    setTimeout(() => setState(''), 2000)
  }
  return (
    <div className="space-y-1.5 text-xs border-t border-[var(--line)] pt-2.5 first:border-0 first:pt-0">
      <button className="btn w-full flex items-center justify-center gap-1.5" disabled={state === 'busy'} onClick={() => void share()}>
        {state === 'copied' ? <Check size={13} className="text-[var(--ok)]" /> : <Link2 size={13} />}
        {state === 'copied' ? t('Lien copié') : state === 'shared' ? t('Partagé') : t('Copier un lien vers une copie du projet')}
      </button>
      <div className="text-[var(--muted)] leading-relaxed">{t('Le projet voyage dans le lien lui-même : rien n’est envoyé à un serveur. Qui l’ouvre en reçoit sa propre copie.')}</div>
    </div>
  )
}

function PhoneLink() {
  const { houseId } = useStorePick('houseId')
  const [addresses, setAddresses] = useState<string[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [copied, setCopied] = useState(false)
  useEffect(() => { api.network().then((r) => setAddresses(r.addresses), () => setFailed(true)) }, [])
  // already opened through a network address: that one works, reuse it
  const host = LOOPBACK.has(location.hostname) ? addresses?.[0] : location.hostname
  const url = host && houseId ? `${location.protocol}//${host}${location.port ? `:${location.port}` : ''}/?house=${encodeURIComponent(houseId)}&mode=tour` : null

  if (failed) return <div className="text-xs text-[var(--muted)]">{t('Serveur injoignable.')}</div>
  if (!url) {
    return addresses === null ? <div className="text-xs text-[var(--muted)]">…</div>
      : <div className="text-xs text-[var(--muted)] leading-relaxed">{t('Le serveur n’écoute que sur cette machine. Relancez-le avec CRIB_HOST=0.0.0.0 pour l’ouvrir depuis un téléphone.')}</div>
  }
  return (
    <div className="space-y-2.5 text-xs">
      <div className="grid place-items-center"><QRCode text={url} /></div>
      <div className="text-[var(--muted)] leading-relaxed">{t('Scannez avec l’appareil photo d’un téléphone connecté au même Wi-Fi : la visite de ce projet s’ouvre.')}</div>
      <div className="flex items-center gap-1">
        <code className="flex-1 min-w-0 truncate rounded-md bg-[var(--bg)] border border-[var(--line)] px-2 py-1 text-[11px]" title={url}>{url}</code>
        <button className="btn !px-2 !py-1" title={t('Copier le lien')} aria-label={t('Copier le lien')}
          onClick={() => void navigator.clipboard?.writeText(url).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500) })}>
          {copied ? <Check size={13} className="text-[var(--ok)]" /> : <Copy size={13} />}
        </button>
      </div>
    </div>
  )
}
