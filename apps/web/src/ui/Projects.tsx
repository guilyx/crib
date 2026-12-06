import { useState } from 'react'
import { Copy, FilePlus2, FileUp, FolderOpen, HardDrive, Pencil, Trash2, X } from 'lucide-react'
import { useStore, useStorePick } from '../store/useStore'
import { backendKind } from '../lib/api'
import { t, useLang } from '../lib/i18n'

/** Project switcher: create, duplicate, rename and delete the houses on this machine. */
export function Projects({ onClose }: { onClose: () => void }) {
  useLang()
  const { houses, houseId, loadHouse, createProject, renameProject, deleteProject, importProject } = useStorePick('houses', 'houseId', 'loadHouse', 'createProject', 'renameProject', 'deleteProject', 'importProject')
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [confirm, setConfirm] = useState<string | null>(null)

  const create = async (copyFrom?: string) => {
    const n = name.trim() || (copyFrom ? t('{name} (copie)', { name: houses.find((h) => h.id === copyFrom)?.name ?? t('Projet') }) : t('Nouveau projet'))
    setBusy(true)
    try { await createProject(n, copyFrom); setName(''); onClose() } finally { setBusy(false) }
  }

  return (
    <div className="absolute inset-0 z-40 grid place-items-center bg-black/60 p-4" onPointerDown={onClose}>
      <div className="panel w-full max-w-md p-4 space-y-3" onPointerDown={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-2">
          <FolderOpen size={16} className="text-[var(--accent)]" />
          <span className="font-semibold">{t('Projets')}</span>
          <button className="ml-auto text-[var(--muted)]" onClick={onClose}><X size={16} /></button>
        </div>

        <div className="space-y-1 max-h-[45vh] overflow-auto scroll">
          {houses.map((h) => (
            <div key={h.id} className={`flex items-center gap-2 rounded-lg px-2 py-1.5 ${h.id === houseId ? 'bg-[var(--accent)]/15 border border-[var(--accent)]/40' : 'border border-transparent hover:bg-white/5'}`}>
              <button className="flex-1 text-left" onClick={() => { void loadHouse(h.id); onClose() }}>
                <div className="text-sm">{h.name}</div>
                <div className="text-[11px] text-[var(--muted)]">{h.levels ?? 1} {t('niveau')}{(h.levels ?? 1) > 1 ? 'x' : ''} · {h.id}</div>
              </button>
              <button className="btn !px-1.5" title={t('Renommer')} onClick={async () => {
                const n = prompt(t('Nom du projet'), h.name)
                if (n && h.id === houseId) await renameProject(n)
                else if (n) { await loadHouse(h.id); await renameProject(n) }
              }}><Pencil size={13} /></button>
              <button className="btn !px-1.5" title={t('Dupliquer')} onClick={() => void create(h.id)}><Copy size={13} /></button>
              <button className="btn !px-1.5 !border-red-900 text-red-300" title={t('Supprimer')}
                onClick={() => setConfirm(h.id)}><Trash2 size={13} /></button>
            </div>
          ))}
          {!houses.length && <div className="text-xs text-[var(--muted)] py-6 text-center">{t('Aucun projet — créez-en un pour commencer.')}</div>}
        </div>

        {confirm && (
          <div className="text-xs bg-red-950/60 border border-red-900 rounded-lg p-2 flex items-center gap-2">
            {t('Supprimer « {name} » et tout son contenu ?', { name: houses.find((h) => h.id === confirm)?.name ?? '' })}
            <button className="btn !py-0.5 !border-red-800 text-red-200 ml-auto" onClick={async () => { await deleteProject(confirm); setConfirm(null) }}>{t('Supprimer')}</button>
            <button className="btn !py-0.5" onClick={() => setConfirm(null)}>{t('Annuler')}</button>
          </div>
        )}

        <div className="border-t border-[var(--line)] pt-3 flex gap-2">
          <input className="input flex-1" placeholder={t('Nom du nouveau projet')} value={name}
            onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') void create() }} />
          <button className="btn btn-primary flex items-center gap-1" disabled={busy} onClick={() => void create()}>
            <FilePlus2 size={14} />{t('Créer')}
          </button>
        </div>
        <div className="flex items-center gap-2">
          <label className="btn text-xs flex items-center gap-1 cursor-pointer" title={t('Un projet Crib exporté, ou une pièce scannée avec un iPhone (export RoomPlan)')}>
            <FileUp size={13} />{t('Importer un projet ou un scan (.json)')}
            <input type="file" accept="application/json,.json" className="hidden" onChange={async (e) => {
              const f = e.target.files?.[0]
              if (!f) return
              setBusy(true)
              try { await importProject(f); onClose() } catch (err) { useStore.setState({ error: (err as Error).message }) } finally { setBusy(false) }
            }} />
          </label>
          {backendKind() === 'browser' && <span className="text-[11px] text-[var(--muted)] flex items-center gap-1" title={t('Les projets restent dans ce navigateur. Exportez-les en .json pour les sauvegarder ou les ouvrir ailleurs.')}><HardDrive size={12} />{t('dans ce navigateur')}</span>}
        </div>
        <div className="text-[11px] text-[var(--muted)]">{t('Un nouveau projet démarre sur un niveau vide : dessinez les pièces dans l’onglet Plan (outil Pièce), puis meublez.')}</div>
      </div>
    </div>
  )
}
