import { lazy, Suspense, useEffect, useState } from 'react'
import { TopBar } from './ui/TopBar'
import { SidePanel } from './ui/SidePanel'
import { PlanView } from './ui/PlanView'
import { Joystick } from './ui/Joystick'
import { selectedItems, useStore, useStorePick, type Tool } from './store/useStore'
import { nudge, rotateGroup } from './lib/arrange'
import { t, useLang } from './lib/i18n'
import { CATALOG } from './lib/catalog'
import { RenderHud } from './ui/RenderHud'
import { Projects } from './ui/Projects'
import { EmptyHint, Welcome } from './ui/Welcome'
import { Toasts } from './ui/Toasts'
import { Shortcuts } from './ui/Shortcuts'
import { ModeBar } from './ui/ModeBar'
import { Toolbar } from './ui/Toolbar'

// The 3D view is most of the code (three.js, the renderer, its effects): it downloads alongside
// the interface instead of before it, so the panels, the plan and the welcome screen draw at once.
const Scene = lazy(() => import('./three/Scene').then((m) => ({ default: m.Scene })))
// the assistant and the AI restyle: one chunk, loaded when either is first opened
const AIPanels = lazy(() => import('./ui/AIPanels'))
// ?demo (the cinematic tour used to record the promo) ships as its own chunk
const DemoOverlay = lazy(() => import('./ui/DemoOverlay').then((m) => ({ default: m.DemoOverlay })))

function DebugHud() {
  const [txt, setTxt] = useState('')
  useEffect(() => { const t = setInterval(() => { const w = window as unknown as { __cribDebug?: string }; const st = useStore.getState(); setTxt(`${w.__cribDebug ?? '-'} | mode ${st.mode} level ${st.levelId} items ${st.design.items.length} err ${st.error}`) }, 200); return () => clearInterval(t) }, [])
  return <div id="debug-hud" className="absolute bottom-1 left-1 z-30 text-[10px] font-mono bg-black/70 px-1">{txt}</div>
}

function AIHost() {
  const open = useStore((s) => s.assistantOpen || s.restyleOpen)
  return open ? <Suspense fallback={null}><AIPanels /></Suspense> : null
}

function ProjectsHost() {
  const open = useStore((s) => s.projectsOpen)
  if (!open) return null
  return <Projects onClose={() => useStore.setState({ projectsOpen: false })} />
}

export default function App() {
  useLang()
  const { init, error, mode, plan, pointerLocked, undo, redo, setTool, placing, panelOpen, demo, houses } = useStorePick('init', 'error', 'mode', 'plan', 'pointerLocked', 'undo', 'redo', 'setTool', 'placing', 'panelOpen', 'demo', 'houses')
  const isTouch = 'ontouchstart' in window
  useEffect(() => {
    void init()
    if (useStore.getState().demo) void import('./demo').then((m) => m.installDemoApi())
  }, [init])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return
      const s = useStore.getState()
      const mod = e.ctrlKey || e.metaKey, key = e.key.toLowerCase()
      const sel = selectedItems(s)
      const picked = () => s.design.items.filter((i) => sel.includes(i.id))
      const editing = s.mode === 'design' || s.mode === 'plan'
      if (e.key === '?') { useStore.setState({ shortcutsOpen: !s.shortcutsOpen }); return }
      if (e.key === '/' || (mod && key === 'k')) { e.preventDefault(); useStore.setState({ assistantOpen: true }); return }
      if (e.key === 'Escape') { useStore.setState({ placing: null, selectedId: null, multi: [], shortcutsOpen: false }); if (document.pointerLockElement) document.exitPointerLock() }
      if (mod && key === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo() }
      if (mod && key === 'y') { e.preventDefault(); redo() }
      if (mod && key === 's') { e.preventDefault(); void s.save() }
      // furniture only: text selections and other objects keep the browser's own copy
      if (mod && key === 'd' && sel.length) { e.preventDefault(); s.duplicateItems(sel) }
      if (mod && key === 'c' && sel.length) { e.preventDefault(); s.copyItems(sel) }
      if (mod && key === 'v' && s.mode !== 'capture') { if (s.pasteItem()) e.preventDefault() }
      if (mod && key === 'a' && editing) { e.preventDefault(); s.selectMany(s.design.items.filter((i) => i.level === s.levelId && !i.locked && !i.hidden).map((i) => i.id)) }
      if (editing) {
        if (e.key === 'Delete' || e.key === 'Backspace') {
          const id = s.selectedId ?? ''
          if (id.startsWith('wall:')) s.removeWall(id.slice(5))
          else if (id.startsWith('opening:')) s.removeOpening(id.slice(8))
          else if (id.startsWith('room:')) s.removeRoom(id.slice(5))
          else if (id.startsWith('stair:')) s.removeStair(id.slice(6))
          else if (sel.length) s.removeItems(sel)
        }
        // arrows nudge on the 5 cm grid (Shift 50 cm, Alt 1 cm); [ and ] turn by 15° (Shift 90°)
        const step = e.shiftKey ? 0.5 : e.altKey ? 0.01 : 0.05
        const arrow = ({ ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] } as Record<string, [number, number]>)[e.key]
        if (arrow && sel.length) { e.preventDefault(); s.updateItems(nudge(picked(), ...arrow)) }
        if ((e.code === 'BracketLeft' || e.code === 'BracketRight') && sel.length) {
          e.preventDefault()
          s.updateItems(rotateGroup(picked(), (e.code === 'BracketLeft' ? 1 : -1) * (e.shiftKey ? Math.PI / 2 : Math.PI / 12)))
        }
        const tools: Record<string, Tool> = { g: 'translate', r: 'rotate', s: 'scale', v: 'select', m: 'measure', w: 'wall', o: 'opening', p: 'room', e: 'stair' }
        if (!mod && !e.altKey && tools[key]) setTool(tools[key])
      }
      if (!mod) { if (e.key === '1') s.setMode('tour'); if (e.key === '2') s.setMode('design'); if (e.key === '3') s.setMode('plan'); if (e.key === '4') s.setMode('capture') }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [undo, redo, setTool])

  return (
    <div className="relative w-full h-full">
      <div className={`absolute inset-0 ${demo ? '' : 'pt-[46px]'}`}>
        {mode === 'plan' ? <div className={`w-full h-full bg-[var(--bg)] ${panelOpen ? 'sm:pl-[340px]' : ''}`}><PlanView /></div> : <Suspense fallback={null}><Scene /></Suspense>}
      </div>
      {!demo && <TopBar />}
      {!demo && <SidePanel />}
      {!demo && <RenderHud />}
      {!demo && <ProjectsHost />}
      {demo && plan && <Suspense fallback={null}><DemoOverlay /></Suspense>}
      {!demo && <Toasts />}
      {!demo && <Shortcuts />}
      {!demo && <AIHost />}
      {!demo && plan && <ModeBar />}
      {!demo && plan && <Toolbar />}
      {!plan && !error && <div className="absolute inset-0 grid place-items-center text-[var(--muted)]">{t('Chargement…')}</div>}
      {!demo && plan && <EmptyHint />}
      {!demo && !plan && !error && houses.length === 0 && <Welcome />}
      {mode === 'tour' && plan && !demo && (
        <>
          {isTouch ? <Joystick /> : !pointerLocked && (
            <div className="absolute bottom-6 left-1/2 -translate-x-1/2 z-10 text-xs text-center panel !bg-[rgba(15,17,21,0.8)] px-4 py-2.5 pointer-events-none space-y-1">
              <div className="font-semibold text-[var(--text)]">{t('Cliquez dans la vue pour marcher')}</div>
              <div className="text-[var(--muted)]">{t('W A S D ou flèches · Maj courir · F vol libre · Échap pour reprendre la souris · ? toutes les touches')}</div>
            </div>
          )}
          <div className={`absolute z-10 bottom-20 sm:bottom-4 right-4 w-[150px] h-[116px] sm:w-[180px] sm:h-[140px] panel overflow-hidden opacity-80 ${panelOpen && isTouch ? 'hidden' : ''}`}><PlanView mini /></div>
        </>
      )}
      {new URLSearchParams(location.search).has('debug') && <DebugHud />}
      {placing && mode !== 'capture' && <div className="absolute top-14 left-1/2 -translate-x-1/2 z-10 text-xs bg-[var(--accent)] text-[var(--ink)] rounded-lg px-3 py-1.5 font-medium shadow-xl">{t('Placer « {name} » : cliquez sur un sol (Échap pour annuler)', { name: t(CATALOG[placing]?.name ?? '') })}</div>}
    </div>
  )
}
