import { useEffect, useMemo, useState } from 'react'
import { Check, Copy, Smartphone } from 'lucide-react'
import { api } from '../lib/api'
import { qrMatrix } from '../lib/qr'
import { t, useLang } from '../lib/i18n'
import { useStorePick } from '../store/useStore'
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
  return (
    <Popover title={t('Ouvrir sur un téléphone')} width={264} className="max-sm:hidden" button={<Smartphone size={15} />}>
      {() => <PhoneLink />}
    </Popover>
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
      {import.meta.env.DEV && <div className="text-[10px] text-[var(--muted)]">{t('Serveur de développement : lancez-le avec « pnpm dev --host » pour qu’un téléphone l’atteigne.')}</div>}
    </div>
  )
}
