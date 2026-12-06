import { useEffect, useRef, useState } from 'react'
import { Loader2, Play, Upload, XCircle } from 'lucide-react'
import { api, backendKind } from '../lib/api'
import { useStore } from '../store/useStore'
import { t, tk, useLang } from '../lib/i18n'
import type { Job, MediaBatch } from '../lib/types'

const JOB_STATUS: Record<Job['status'], string> = {
  running: tk('en cours'), done: tk('terminé'), failed: tk('échec'), cancelled: tk('annulé'),
}

/** Upload photos/videos and run the reconstruction pipeline (COLMAP → Gaussian splat). */
export function Capture() {
  useLang()
  const houseId = useStore((s) => s.houseId)
  const plan = useStore((s) => s.plan)
  const refreshScenes = useStore((s) => s.refreshScenes)
  const [batches, setBatches] = useState<MediaBatch[]>([])
  const [jobs, setJobs] = useState<Job[]>([])
  const [sys, setSys] = useState<Awaited<ReturnType<typeof api.system>> | null>(null)
  const [batch, setBatch] = useState('')
  const [progress, setProgress] = useState<number | null>(null)
  const [sel, setSel] = useState<string[]>([])
  const [name, setName] = useState('')
  const [opts, setOpts] = useState({ fps: 2, max_size: 1600, iters: 7000, sh_degree: 1 })
  const [backend, setBackend] = useState<'colmap' | 'dust3r'>('dust3r')
  const [room, setRoom] = useState<string>('')
  const [openJob, setOpenJob] = useState<Job | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  const refresh = async () => {
    if (!houseId) return
    try {
      const [b, j] = await Promise.all([api.media(houseId), api.jobs()])
      setBatches(b); setJobs(j)
      if (openJob) setOpenJob(await api.job(openJob.id))
    } catch { /* ignore */ }
  }
  useEffect(() => { void refresh(); api.system().then(setSys).catch(() => setSys(null)) }, [houseId]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const running = jobs.some((j) => j.status === 'running')
    if (!running && !openJob) return
    const t = setInterval(() => { void refresh(); void refreshScenes() }, 3000)
    return () => clearInterval(t)
  }, [jobs, openJob]) // eslint-disable-line react-hooks/exhaustive-deps

  const upload = async (files: FileList | null) => {
    if (!houseId || !files?.length) return
    const b = (batch || `batch_${new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '')}`).replace(/[^a-zA-Z0-9_-]/g, '_')
    setProgress(0)
    try {
      await api.upload(houseId, b, Array.from(files), setProgress)
      setBatch(''); setSel((s) => [...new Set([...s, b])])
      await refresh()
    } catch (e) { useStore.setState({ error: (e as Error).message }) } finally { setProgress(null) }
  }

  const start = async () => {
    if (!houseId || !sel.length) return
    const n = (name || sel[0]).replace(/[^a-zA-Z0-9_-]/g, '_')
    try {
      const job = await api.reconstruct(houseId, { name: n, batches: sel, ...opts, backend, room: room || null })
      setOpenJob(job); setName('')
      await refresh()
    } catch (e) { useStore.setState({ error: (e as Error).message }) }
  }

  if (backendKind() === 'browser') {
    return <div className="text-xs text-[var(--muted)] leading-relaxed">{t('La capture photo (Gaussian splats) tourne dans le serveur Crib, sur votre machine : lancez « pnpm api » puis rouvrez cette page.')}</div>
  }
  return (
    <div className="space-y-4">
      <div className="text-xs text-[var(--muted)] leading-relaxed">
        <b className="text-[var(--text)]">{t('Comment filmer :')}</b> {t('une vidéo par pièce, lente et régulière, en tournant sur soi-même puis en longeant les murs, appareil tenu à hauteur d’œil, lumière constante, sans zoom. 30 à 60 s par pièce suffisent (méthode COLMAP). Avec seulement quelques photos par pièce, choisissez DUSt3R.')}
      </div>
      {sys && <div className={`text-xs rounded-md px-2 py-1 ${(sys.cuda && sys.gsplat) || sys.brush ? 'bg-green-950 text-green-300' : 'bg-amber-950 text-amber-300'}`}>
        {sys.cuda ? t('GPU : {gpu}', { gpu: sys.gpu ?? '' }) : t('Pas de GPU CUDA détecté')} · {sys.cuda && sys.gsplat ? t('gsplat prêt')
          : sys.brush ? t('entraînement avec Brush (sans CUDA)') : t('installez gsplat (uv sync --extra gpu) ou, sans CUDA, Brush')}</div>}

      <section className="space-y-2">
        <div className="label">1. {t('Envoyer des médias')}</div>
        <div className="flex gap-1">
          <input className="input" placeholder={t('nom du lot (ex. salon)')} value={batch} onChange={(e) => setBatch(e.target.value)} />
          <button className="btn btn-primary flex items-center gap-1 whitespace-nowrap" onClick={() => fileRef.current?.click()} disabled={progress !== null}>
            {progress !== null ? <Loader2 size={14} className="animate-spin" /> : <Upload size={14} />}{progress !== null ? `${Math.round(progress * 100)}%` : t('Fichiers')}
          </button>
          <input ref={fileRef} type="file" multiple accept="image/*,video/*" className="hidden" onChange={(e) => void upload(e.target.files)} />
        </div>
        {batches.length > 0 && (
          <div className="space-y-1">
            {batches.map((b) => (
              <label key={b.batch} className="flex items-center gap-2 text-xs rounded-md border border-[var(--line)] px-2 py-1 bg-[var(--panel-2)]">
                <input type="checkbox" checked={sel.includes(b.batch)} onChange={(e) => setSel(e.target.checked ? [...sel, b.batch] : sel.filter((x) => x !== b.batch))} />
                <span className="flex-1 font-medium">{b.batch}</span><span className="text-[var(--muted)]">{t('{n} fichiers', { n: b.count })}</span>
              </label>
            ))}
          </div>
        )}
      </section>

      <section className="space-y-2">
        <div className="label">2. {t('Reconstruire')}</div>
        <input className="input" placeholder={t('nom de la scène (ex. salon)')} value={name} onChange={(e) => setName(e.target.value)} />
        <div className="grid grid-cols-2 gap-1 text-xs">
          <label className="flex flex-col"><span className="label">{t('méthode')}</span>
            <select className="input" value={backend} onChange={(e) => setBackend(e.target.value as 'colmap' | 'dust3r')}>
              <option value="dust3r">{t('DUSt3R — quelques photos')}</option>
              <option value="colmap">{t('COLMAP — vidéos / séries denses')}</option>
            </select></label>
          <label className="flex flex-col"><span className="label">{t('pièce (placement auto)')}</span>
            <select className="input" value={room} onChange={(e) => setRoom(e.target.value)}>
              <option value="">{t('— aucune —')}</option>
              {plan?.levels.flatMap((l) => l.rooms.map((r) => <option key={r.id} value={r.id}>{r.name} ({l.name})</option>))}
            </select></label>
        </div>
        <div className="grid grid-cols-2 gap-1 text-xs">
          <label className="flex flex-col"><span className="label">{t('images/s (vidéo)')}</span><input className="input" type="number" step={0.5} value={opts.fps} onChange={(e) => setOpts({ ...opts, fps: +e.target.value })} /></label>
          <label className="flex flex-col"><span className="label">{t('taille max (px)')}</span><input className="input" type="number" step={100} value={opts.max_size} onChange={(e) => setOpts({ ...opts, max_size: +e.target.value })} /></label>
          <label className="flex flex-col"><span className="label">{t('itérations')}</span><input className="input" type="number" step={500} value={opts.iters} onChange={(e) => setOpts({ ...opts, iters: +e.target.value })} /></label>
          <label className="flex flex-col"><span className="label">{t('degré SH')}</span><input className="input" type="number" min={0} max={3} value={opts.sh_degree} onChange={(e) => setOpts({ ...opts, sh_degree: +e.target.value })} /></label>
        </div>
        <button className="btn btn-primary w-full flex items-center justify-center gap-1" disabled={!sel.length} onClick={() => void start()}><Play size={14} />{t('Lancer la reconstruction · {n} lot(s)', { n: sel.length })}</button>
      </section>

      <section className="space-y-2">
        <div className="label">3. {t('Tâches')}</div>
        {jobs.length === 0 && <div className="text-xs text-[var(--muted)]">{t('Aucune tâche.')}</div>}
        {jobs.map((j) => (
          <div key={j.id} className="rounded-md border border-[var(--line)] bg-[var(--panel-2)] px-2 py-1.5 text-xs space-y-1">
            <div className="flex items-center gap-2">
              {j.status === 'running' && <Loader2 size={12} className="animate-spin text-[var(--accent)]" />}
              <span className="font-medium flex-1">{j.scene}</span>
              <span className={j.status === 'done' ? 'text-green-400' : j.status === 'failed' ? 'text-red-400' : 'text-[var(--muted)]'}>{t(JOB_STATUS[j.status])}</span>
              {j.status === 'running' && <button title={t('Annuler')} onClick={() => api.cancel(j.id).then(refresh)}><XCircle size={14} /></button>}
              <button className="underline" onClick={async () => setOpenJob(openJob?.id === j.id ? null : await api.job(j.id))}>{t('journal')}</button>
            </div>
            {j.error && <div className="text-red-300">{j.error}</div>}
            {openJob?.id === j.id && (
              <div>
                {openJob.progress?.stage && <div className="flex items-center gap-2"><span>{openJob.progress.stage}</span><div className="flex-1 h-1.5 bg-black/40 rounded"><div className="h-full bg-[var(--accent)] rounded" style={{ width: `${Math.round((openJob.progress.progress ?? 0) * 100)}%` }} /></div></div>}
                <pre className="mt-1 max-h-48 overflow-auto bg-black/40 rounded p-1 text-[10px] whitespace-pre-wrap">{(openJob.tail ?? []).join('\n')}</pre>
              </div>
            )}
          </div>
        ))}
      </section>
    </div>
  )
}
