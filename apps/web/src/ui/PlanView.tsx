import { useEffect, useMemo, useRef, useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { useStore, centroid, issuesOf, pointInPoly, selectedItems } from '../store/useStore'
import { CATALOG, DRAG_TYPE } from '../lib/catalog'
import { within } from '../lib/arrange'
import { drawStair } from '../lib/stairs'
import { placeOpenings, polyArea, wallLength } from '../lib/geometry'
import { effectiveLevel } from '../lib/structure'
import { t, useLang } from '../lib/i18n'
import { TopViewParts } from './TopView'
import type { DesignItem, Stair, Vec2, Wall } from '../lib/types'
import { dataUrl } from '../lib/api'

const GRID = 0.05          // 5 cm placement grid
const SNAP_POINT = 0.28    // snap radius to another wall's endpoint, in metres
const snap = (v: number) => Math.round(v / GRID) * GRID

type Drag =
  | { kind: 'items'; hit: string; start: Record<string, Vec2>; ax: number; az: number }
  | { kind: 'box'; start: Vec2; now: Vec2; room?: string }
  | { kind: 'stair'; start: Vec2; now: Vec2 }
  | { kind: 'wall'; id: string; from: Vec2; to: Vec2; ax: number; az: number }
  | { kind: 'end'; id: string; end: 'from' | 'to' }
  | { kind: 'room'; start: Vec2; now: Vec2 }
  | { kind: 'pan'; sx: number; sy: number; vx: number; vy: number }

/**
 * 2D plan: the drawing board where the building itself is authored.
 * Rooms and walls drawn here are written to plan.json; furniture is dragged from the same view.
 */
export function PlanView({ mini = false }: { mini?: boolean }) {
  useLang()
  const plan = useStore((s) => s.plan)
  const design = useStore((s) => s.design)
  const levelId = useStore((s) => s.levelId)
  const items = useStore((s) => s.design.items)
  const overrides = useStore((s) => s.design.rooms)
  const selectedId = useStore((s) => s.selectedId)
  const selected = useStore(useShallow(selectedItems))
  const issues = useStore(issuesOf)
  const tool = useStore((s) => s.tool)
  const placing = useStore((s) => s.placing)
  const select = useStore((s) => s.select)
  const teleport = useStore((s) => s.teleport)
  const addItem = useStore((s) => s.addItem)
  const svg = useRef<SVGSVGElement>(null)
  const [drag, setDrag] = useState<Drag | null>(null)
  const [cursor, setCursor] = useState<Vec2 | null>(null)
  /** vertices of a room being drawn point by point (a click without a drag starts one) */
  const [poly, setPoly] = useState<Vec2[]>([])
  const houseId = useStore((s) => s.houseId)
  const backdropId = useStore((s) => s.backdropId)
  const calibrate = useStore((s) => s.calibrate)
  const backdrop = plan?.drawings?.find((d) => d.id === backdropId)
  const [backdropSize, setBackdropSize] = useState<[number, number]>([1000, 700])
  useEffect(() => {
    if (!backdrop || !houseId) return
    const img = new Image()
    img.onload = () => setBackdropSize([img.naturalWidth, img.naturalHeight])
    img.src = dataUrl(houseId, backdrop.file)
  }, [backdrop, houseId])
  const level = plan?.levels.find((l) => l.id === levelId)
  const eff = useMemo(() => (plan ? effectiveLevel(plan, design, levelId) : null), [plan, design, levelId])

  // ---- viewport ---------------------------------------------------------------------------
  const fit = useMemo(() => {
    const pad = 2
    const bd = backdrop?.transform && !backdrop.hidden
      ? [[backdrop.transform.x, backdrop.transform.y], [backdrop.transform.x + backdropSize[0] * backdrop.transform.scale, backdrop.transform.y + backdropSize[1] * backdrop.transform.scale]] as Vec2[]
      : []
    const pts = [...(plan?.levels.flatMap((l) => [...l.rooms.flatMap((r) => r.polygon), ...l.walls.flatMap((w) => [w.from, w.to])]) ?? []), ...bd]
    if (!pts.length) return { x: -2, y: -2, w: 16, h: 12 }
    const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1])
    const x0 = Math.min(...xs) - pad, y0 = Math.min(...ys) - pad
    return { x: x0, y: y0, w: Math.max(Math.max(...xs) + pad - x0, 4), h: Math.max(Math.max(...ys) + pad - y0, 4) }
  }, [plan, backdrop, backdropSize])
  const [view, setView] = useState(fit)
  const touched = useRef(false)
  useEffect(() => { if (!touched.current) setView(fit) }, [fit])

  // one listener for the life of the view, calling the latest handler: an effect below the early
  // return would run on some renders and not others, and React refuses a changing hook order
  const keys = useRef<(e: KeyboardEvent) => void>(undefined)
  useEffect(() => {
    const on = (e: KeyboardEvent) => keys.current?.(e)
    window.addEventListener('keydown', on)
    return () => window.removeEventListener('keydown', on)
  }, [])

  if (!plan || !level || !eff) return null

  const toPlan = (e: { clientX: number; clientY: number }): Vec2 => {
    const r = svg.current!.getBoundingClientRect()
    const s = Math.min(r.width / view.w, r.height / view.h)
    const ox = (r.width - view.w * s) / 2, oy = (r.height - view.h * s) / 2
    return [view.x + (e.clientX - r.left - ox) / s, view.y + (e.clientY - r.top - oy) / s]
  }
  /** grid snap, plus a stronger pull to existing wall endpoints so drawings stay watertight */
  const snapPoint = (p: Vec2, skip?: string): Vec2 => {
    let best: { d: number; p: Vec2 } | null = null
    for (const w of eff.walls) {
      if (w.id === skip) continue
      for (const e of [w.from, w.to]) {
        const d = Math.hypot(e[0] - p[0], e[1] - p[1])
        if (d < SNAP_POINT && (!best || d < best.d)) best = { d, p: [e[0], e[1]] }
      }
    }
    return best ? best.p : [snap(p[0]), snap(p[1])]
  }
  const levelItems = items.filter((i) => i.level === level.id && !i.hidden)
  const px = (n: number) => n * (view.w / 800) // keep stroke widths constant on screen

  // ---- pointer handling -------------------------------------------------------------------
  const onDown = (e: React.PointerEvent) => {
    if (mini) return
    const p = toPlan(e)
    const pan = () => { setDrag({ kind: 'pan', sx: e.clientX, sy: e.clientY, vx: view.x, vy: view.y }); touched.current = true }
    if (e.button === 1 || e.button === 2) return pan()
    if (e.button !== 0) return
    const st = useStore.getState()
    // Shift keeps the piece in hand to place several
    if (placing) { addItem(placing, [p[0], level.elevation, p[1]]); if (!e.shiftKey) useStore.setState({ placing: null }); return }
    if (tool === 'wall') {
      const q = snapPoint(p)
      const d0 = st.wallDraft
      if (!d0) { useStore.setState({ wallDraft: q }); return }
      const end = straighten(d0, q)
      if (Math.hypot(end[0] - d0[0], end[1] - d0[1]) > 0.1) st.addWall(d0, end)
      useStore.setState({ wallDraft: e.ctrlKey ? end : null })
      return
    }
    if (tool === 'calibrate') {
      const c = useStore.getState().calibrate
      if (!c.a || c.b) useStore.setState({ calibrate: { a: p, b: null } })
      else useStore.setState({ calibrate: { a: c.a, b: p } })
      return
    }
    if (tool === 'room') { setDrag({ kind: 'room', start: [snap(p[0]), snap(p[1])], now: [snap(p[0]), snap(p[1])] }); return }
    if (tool === 'stair') { const q: Vec2 = [snap(p[0]), snap(p[1])]; setDrag({ kind: 'stair', start: q, now: q }); return }
    if (tool === 'opening') {
      const hit = nearestWall(eff.walls, p, 0.4)
      if (hit) st.addOpening(hit.wall.id, hit.offset, 'door')
      return
    }
    // select tool: endpoints of the selected wall first, then items, walls, rooms
    if (selectedId?.startsWith('wall:')) {
      const w = eff.walls.find((x) => x.id === selectedId.slice(5))
      if (w) {
        for (const end of ['from', 'to'] as const) {
          if (Math.hypot(w[end][0] - p[0], w[end][1] - p[1]) < 0.35) { setDrag({ kind: 'end', id: w.id, end }); return }
        }
      }
    }
    const it = [...levelItems].reverse().find((i) => !i.locked && hitItem(i, p))
    if (it) {
      if (e.shiftKey || e.ctrlKey || e.metaKey) { st.toggleSelect(it.id); return }
      // a piece of a selected group drags the whole group
      const ids = selected.includes(it.id) ? selected : [it.id]
      if (!selected.includes(it.id)) select(it.id)
      setDrag({ kind: 'items', hit: it.id, ax: p[0], az: p[1], start: Object.fromEntries(levelItems.filter((i) => ids.includes(i.id)).map((i) => [i.id, [i.position[0], i.position[2]]])) })
      return
    }
    if (e.shiftKey) return pan() // Shift-drag on the floor still pans
    const stair = level.stairs?.find((x) => hitStair(x, p))
    if (stair) { select(`stair:${stair.id}`); return }
    const hit = nearestWall(eff.walls, p, 0.25)
    if (hit) { select(`wall:${hit.wall.id}`); setDrag({ kind: 'wall', id: hit.wall.id, from: hit.wall.from, to: hit.wall.to, ax: p[0], az: p[1] }); return }
    // a click picks the room under it, a drag draws a box around furniture
    setDrag({ kind: 'box', start: p, now: p, room: level.rooms.find((r) => pointInPoly(p, r.polygon))?.id })
  }

  const onMove = (e: React.PointerEvent) => {
    const p = toPlan(e)
    setCursor(p)
    if (!drag) return
    const st = useStore.getState()
    if (drag.kind === 'pan') {
      const r = svg.current!.getBoundingClientRect()
      const s = Math.min(r.width / view.w, r.height / view.h)
      setView({ ...view, x: drag.vx - (e.clientX - drag.sx) / s, y: drag.vy - (e.clientY - drag.sy) / s })
    } else if (drag.kind === 'items') {
      const ids = Object.keys(drag.start), dx = p[0] - drag.ax, dz = p[1] - drag.az
      if (Math.hypot(dx, dz) < px(3)) return // a click, not a drag yet
      // one piece lands on the grid; a group moves by whole grid steps, keeping its layout
      st.updateItems(Object.fromEntries(ids.map((id) => {
        const [x, z] = drag.start[id]
        return [id, { position: ids.length === 1 ? [snap(x + dx), level.elevation, snap(z + dz)] : [x + snap(dx), level.elevation, z + snap(dz)] }]
      })))
    } else if (drag.kind === 'box') {
      setDrag({ ...drag, now: p })
    } else if (drag.kind === 'stair') {
      setDrag({ ...drag, now: [snap(p[0]), snap(p[1])] })
    } else if (drag.kind === 'end') {
      const w = eff.walls.find((x) => x.id === drag.id)
      if (w) {
        const q = snapPoint(p, w.id)
        st.moveWall(w.id, drag.end === 'from' ? q : w.from, drag.end === 'to' ? q : w.to)
      }
    } else if (drag.kind === 'wall') {
      const dx = snap(p[0] - drag.ax), dz = snap(p[1] - drag.az)
      st.moveWall(drag.id, [drag.from[0] + dx, drag.from[1] + dz], [drag.to[0] + dx, drag.to[1] + dz])
    } else if (drag.kind === 'room') {
      setDrag({ ...drag, now: [snap(p[0]), snap(p[1])] })
    }
  }

  /** turn a closed outline into a room plus its walls */
  const commitRoom = (pts: Vec2[]) => {
    if (pts.length < 3) return
    const st = useStore.getState()
    st.batch(() => {
      st.addRoom(pts)
      for (let i = 0; i < pts.length; i++) st.addWall(pts[i], pts[(i + 1) % pts.length], { thickness: 0.1 })
    })
    st.setTool('select')
    setPoly([])
  }

  const onUp = (e?: React.PointerEvent) => {
    const st = useStore.getState()
    if (drag?.kind === 'box') {
      setDrag(null)
      if (Math.hypot(drag.now[0] - drag.start[0], drag.now[1] - drag.start[1]) < px(8)) return select(drag.room ? `room:${drag.room}` : null)
      const ids = within(levelItems, drag.start, drag.now)
      return st.selectMany(e?.ctrlKey || e?.metaKey ? [...new Set([...selected, ...ids])] : ids)
    }
    // a click (no drag) on one piece of a group picks that piece alone
    if (drag?.kind === 'items' && e && Object.keys(drag.start).length > 1) {
      const p = toPlan(e)
      if (Math.hypot(p[0] - drag.ax, p[1] - drag.az) < px(3)) { setDrag(null); return select(drag.hit) }
    }
    if (drag?.kind === 'stair') {
      setDrag(null)
      if (st.addStair(drag.start, drag.now)) st.setTool('select')
      return
    }
    if (drag?.kind === 'room') {
      const moved = Math.hypot(drag.now[0] - drag.start[0], drag.now[1] - drag.start[1])
      if (moved < 0.25) {
        // a click rather than a drag: start (or extend) a point-by-point outline
        const p = drag.start
        setDrag(null)
        if (poly.length >= 3 && Math.hypot(p[0] - poly[0][0], p[1] - poly[0][1]) < 0.35) commitRoom(poly)
        else setPoly([...poly, p])
        return
      }
    }
    void e
    if (drag?.kind === 'room') {
      const [a, b] = [drag.start, drag.now]
      const w = Math.abs(b[0] - a[0]), h = Math.abs(b[1] - a[1])
      if (w > 0.5 && h > 0.5) {
        const x0 = Math.min(a[0], b[0]), y0 = Math.min(a[1], b[1]), x1 = Math.max(a[0], b[0]), y1 = Math.max(a[1], b[1])
        // a room you draw comes with its walls, which is what "draw a room" means
        commitRoom([[x0, y0], [x1, y0], [x1, y1], [x0, y1]])
      }
    }
    if (drag) useStore.getState().endGesture() // the next drag is its own undo step
    setDrag(null)
  }

  const onWheel = (e: React.WheelEvent) => {
    if (mini) return
    const p = toPlan(e)
    const k = e.deltaY > 0 ? 1.15 : 1 / 1.15
    touched.current = true
    setView({ x: p[0] - (p[0] - view.x) * k, y: p[1] - (p[1] - view.y) * k, w: view.w * k, h: view.h * k })
  }

  // the room being drawn point by point: Enter closes it, Escape drops it
  keys.current = (e) => {
    if (!poly.length) return
    if (e.key === 'Enter') commitRoom(poly)
    if (e.key === 'Escape') setPoly([])
  }

  const draft = useStore.getState().wallDraft
  const stairDraft = drag?.kind === 'stair' ? drawStair(drag.start, drag.now, level) : null
  const roomRect = drag?.kind === 'room' ? drag : null

  return (
    <svg ref={svg} viewBox={`${view.x} ${view.y} ${view.w} ${view.h}`} className="w-full h-full select-none" role={mini ? undefined : "application"} aria-label={mini ? undefined : t('Plan')}
      style={{ touchAction: 'none', cursor: tool === 'select' ? 'default' : 'crosshair' }}
      onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerLeave={() => onUp()}
      onWheel={onWheel} onContextMenu={(e) => e.preventDefault()}
      onDragOver={(e) => { if (!mini && e.dataTransfer.types.includes(DRAG_TYPE)) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy' } }}
      onDrop={(e) => {
        const id = e.dataTransfer.getData(DRAG_TYPE)
        if (mini || !CATALOG[id]) return
        e.preventDefault()
        const p = toPlan(e)
        addItem(id, [snap(p[0]), level.elevation, snap(p[1])])
      }}>
      <defs>
        <pattern id="grid" width="1" height="1" patternUnits="userSpaceOnUse">
          <path d="M 1 0 L 0 0 0 1" fill="none" stroke="#2a2f3a" strokeWidth={px(0.6)} />
        </pattern>
      </defs>
      {backdrop?.transform && !backdrop.hidden && houseId && (
        <image href={dataUrl(houseId, backdrop.file)} opacity={backdrop.transform.opacity}
          x={0} y={0} width={backdropSize[0] * backdrop.transform.scale} height={backdropSize[1] * backdrop.transform.scale}
          transform={`translate(${backdrop.transform.x} ${backdrop.transform.y}) rotate(${backdrop.transform.rotation})`}
          style={{ pointerEvents: 'none', imageRendering: 'auto' }} preserveAspectRatio="none" />
      )}
      <rect x={view.x} y={view.y} width={view.w} height={view.h} fill="url(#grid)" />

      {/* rooms */}
      {level.rooms.map((r) => {
        const sel = selectedId === `room:${r.id}`
        return (
          <g key={r.id}>
            <polygon points={r.polygon.map((p) => p.join(',')).join(' ')}
              fill={sel ? 'rgba(245,185,66,0.18)' : 'rgba(255,255,255,0.05)'}
              stroke={sel ? '#f5b942' : '#3a4150'} strokeWidth={px(1)} />
          </g>
        )
      })}

      {/* walls, with their openings cut out */}
      {eff.walls.map((w) => {
        const sel = selectedId === `wall:${w.id}`
        return (
          <g key={w.id}>
            <line x1={w.from[0]} y1={w.from[1]} x2={w.to[0]} y2={w.to[1]}
              stroke={sel ? '#f5b942' : w.exterior ? '#e6e2da' : '#9aa2b1'}
              strokeWidth={Math.max(w.thickness, 0.06)} strokeLinecap="butt" />
            {eff.openings.filter((o) => o.wall === w.id).map((o) => {
              const pl = placeOpenings(w, [o], 0)[0]
              const a = Math.atan2(w.to[1] - w.from[1], w.to[0] - w.from[0])
              const hx = Math.cos(a) * o.width / 2, hy = Math.sin(a) * o.width / 2
              const on = selectedId === `opening:${o.id}`
              return (
                <line key={o.id} x1={pl.center[0] - hx} y1={pl.center[2] - hy} x2={pl.center[0] + hx} y2={pl.center[2] + hy}
                  stroke={on ? '#4fb3ff' : '#141821'} strokeWidth={Math.max(w.thickness, 0.06) * 1.05}
                  onPointerDown={(e) => { if (!mini && tool === 'select') { e.stopPropagation(); select(`opening:${o.id}`) } }} />
              )
            })}
            {sel && !mini && [w.from, w.to].map((p, i) => (
              <circle key={i} cx={p[0]} cy={p[1]} r={px(6)} fill="#f5b942" stroke="#111" strokeWidth={px(1)} />
            ))}
            {sel && !mini && (
              <text x={(w.from[0] + w.to[0]) / 2} y={(w.from[1] + w.to[1]) / 2 - 0.18} textAnchor="middle"
                fill="#f5b942" fontSize={view.w / 70} style={{ pointerEvents: 'none' }}>{wallLength(w).toFixed(2)} m</text>
            )}
          </g>
        )
      })}

      {/* stairs: the flight with its treads, an arrow up; the hole a flight from below makes */}
      {(level.floorHoles ?? []).map((h, i) => (
        <polygon key={i} points={h.map((p) => p.join(',')).join(' ')} fill="rgba(15,17,21,0.6)" stroke="#6b7484" strokeWidth={px(1)} strokeDasharray={`${px(4)} ${px(3)}`} style={{ pointerEvents: 'none' }} />
      ))}
      {(level.stairs ?? []).map((st) => <StairPlan key={st.id} stair={st} on={selectedId === `stair:${st.id}`} px={px} fontSize={view.w / 80} />)}
      {stairDraft && <StairPlan stair={stairDraft} on px={px} fontSize={view.w / 80} />}

      {/* furniture footprints; red when it clashes with something */}
      {levelItems.map((i) => {
        const e = CATALOG[i.catalog]
        if (!e) return null
        const sel = selected.includes(i.id)
        const bad = !mini && issues.has(i.id)
        const red = issues.get(i.id)?.some((x) => !x.soft) ? '#ef4444' : '#f59e0b'
        return (
          <g key={i.id} transform={`translate(${i.position[0]} ${i.position[2]}) rotate(${(-i.rotationY * 180) / Math.PI})`}>
            <g transform={`scale(${i.scale[0]} ${i.scale[2]})`}><TopViewParts entry={e} color={i.color} opacity={mini ? 0.7 : 0.9} stroke={px(0.6)} /></g>
            <rect x={-e.size[0] * i.scale[0] / 2} y={-e.size[2] * i.scale[2] / 2} width={e.size[0] * i.scale[0]} height={e.size[2] * i.scale[2]}
              fill={sel ? 'rgba(245,185,66,0.25)' : bad ? `${red}2e` : 'none'} stroke={bad ? red : sel ? '#f5b942' : 'rgba(107,116,132,0.6)'}
              strokeWidth={px(sel || bad ? 1.5 : 0.75)} strokeDasharray={bad && sel ? `${px(4)} ${px(2)}` : undefined} />
          </g>
        )
      })}
      {drag?.kind === 'box' && (
        <rect x={Math.min(drag.start[0], drag.now[0])} y={Math.min(drag.start[1], drag.now[1])}
          width={Math.abs(drag.now[0] - drag.start[0])} height={Math.abs(drag.now[1] - drag.start[1])}
          fill="rgba(245,185,66,0.08)" stroke="#f5b942" strokeWidth={px(1)} strokeDasharray={`${px(4)} ${px(3)}`} />
      )}

      {/* room names on top of the furniture, with an ink halo so they read over anything */}
      {!mini && level.rooms.map((r) => {
        const c = centroid(r.polygon)
        return (
          <text key={r.id} x={c[0]} y={c[1]} textAnchor="middle" fill="#e8eaf0" fontSize={view.w / 60} fontWeight={600}
            stroke="#0f1115" strokeOpacity={0.85} strokeWidth={px(3)} strokeLinejoin="round" paintOrder="stroke" style={{ pointerEvents: 'none' }}>
            {overrides[r.id]?.name ?? r.name}
            <tspan x={c[0]} dy={view.w / 55} fill="#9aa3b2" fontWeight={400} fontSize={view.w / 80}>{polyArea(r.polygon).toFixed(1)} m²</tspan>
          </text>
        )
      })}

      {/* live feedback for the drawing tools */}
      {draft && cursor && tool === 'wall' && (
        <line x1={draft[0]} y1={draft[1]} x2={straighten(draft, cursor)[0]} y2={straighten(draft, cursor)[1]}
          stroke="#4fb3ff" strokeWidth={0.1} strokeDasharray={`${px(6)} ${px(4)}`} />
      )}
      {roomRect && (
        <rect x={Math.min(roomRect.start[0], roomRect.now[0])} y={Math.min(roomRect.start[1], roomRect.now[1])}
          width={Math.abs(roomRect.now[0] - roomRect.start[0])} height={Math.abs(roomRect.now[1] - roomRect.start[1])}
          fill="rgba(79,179,255,0.18)" stroke="#4fb3ff" strokeWidth={px(1.5)} />
      )}
      {poly.length > 0 && (
        <g>
          <polyline points={[...poly, ...(cursor ? [cursor] : [])].map((p) => p.join(',')).join(' ')}
            fill="rgba(79,179,255,0.12)" stroke="#4fb3ff" strokeWidth={px(1.5)} strokeDasharray={`${px(6)} ${px(4)}`} />
          {poly.map((p, i) => <circle key={i} cx={p[0]} cy={p[1]} r={px(i === 0 ? 5 : 3.5)} fill="#4fb3ff" />)}
          <text x={poly[0][0]} y={poly[0][1] - 0.3} textAnchor="middle" fill="#4fb3ff" fontSize={view.w / 70}
            style={{ pointerEvents: 'none' }}>{poly.length < 3 ? t('cliquez les angles') : t('Entrée ou 1er point pour fermer')}</text>
        </g>
      )}
      {calibrate.a && (
        <g>
          <circle cx={calibrate.a[0]} cy={calibrate.a[1]} r={px(5)} fill="#4fb3ff" />
          {calibrate.b && <>
            <circle cx={calibrate.b[0]} cy={calibrate.b[1]} r={px(5)} fill="#4fb3ff" />
            <line x1={calibrate.a[0]} y1={calibrate.a[1]} x2={calibrate.b[0]} y2={calibrate.b[1]} stroke="#4fb3ff" strokeWidth={px(2)} />
          </>}
          {!calibrate.b && cursor && <line x1={calibrate.a[0]} y1={calibrate.a[1]} x2={cursor[0]} y2={cursor[1]} stroke="#4fb3ff" strokeWidth={px(2)} strokeDasharray={`${px(6)} ${px(4)}`} />}
        </g>
      )}
      {!mini && cursor && tool !== 'select' && (
        <circle cx={snap(cursor[0])} cy={snap(cursor[1])} r={px(3)} fill="#4fb3ff" />
      )}

      {/* click a room in the minimap to walk there */}
      {mini && level.rooms.map((r) => {
        const c = centroid(r.polygon)
        return <circle key={r.id} cx={c[0]} cy={c[1]} r={0.25} fill="transparent"
          onPointerDown={() => teleport(level.id, [c[0], level.elevation + 1.62, c[1]])} />
      })}
    </svg>
  )
}

/** keep near-axis runs exactly axis-aligned — hand-drawn plans should still be square */
function straighten(a: Vec2, b: Vec2): Vec2 {
  const dx = b[0] - a[0], dy = b[1] - a[1]
  if (Math.abs(dx) > Math.abs(dy) * 4) return [snap(b[0]), a[1]]
  if (Math.abs(dy) > Math.abs(dx) * 4) return [a[0], snap(b[1])]
  return [snap(b[0]), snap(b[1])]
}

function nearestWall(walls: Wall[], p: Vec2, max: number) {
  let best: { wall: Wall; offset: number; d: number } | null = null
  for (const w of walls) {
    const dx = w.to[0] - w.from[0], dy = w.to[1] - w.from[1]
    const len2 = dx * dx + dy * dy || 1
    const t = Math.max(0, Math.min(1, ((p[0] - w.from[0]) * dx + (p[1] - w.from[1]) * dy) / len2))
    const d = Math.hypot(w.from[0] + dx * t - p[0], w.from[1] + dy * t - p[1])
    if (d < Math.max(max, w.thickness) && (!best || d < best.d)) best = { wall: w, offset: t * Math.sqrt(len2), d }
  }
  return best
}

/** A flight seen from above: outline, one line per tread, an arrow pointing up the stairs. */
function StairPlan({ stair: s, on, px, fontSize }: { stair: Stair; on: boolean; px: (n: number) => number; fontSize: number }) {
  const [dx, dz] = s.dir, nx = -dz * s.width / 2, nz = dx * s.width / 2
  const at = (t: number, side: number): Vec2 => [s.from[0] + dx * t + nx * side, s.from[1] + dz * t + nz * side]
  const len = s.steps * s.run
  const color = on ? '#f5b942' : '#9aa2b1'
  const tip = at(len - 0.05, 0), wing = Math.min(0.2, s.width / 3)
  return (
    <g style={{ pointerEvents: 'none' }}>
      <polygon points={[at(0, 1), at(len, 1), at(len, -1), at(0, -1)].map((p) => p.join(',')).join(' ')} fill={on ? 'rgba(245,185,66,0.15)' : 'rgba(255,255,255,0.06)'} stroke={color} strokeWidth={px(1.2)} />
      {Array.from({ length: s.steps - 1 }, (_, i) => { const a = at((i + 1) * s.run, 1), b = at((i + 1) * s.run, -1); return <line key={i} x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} stroke={color} strokeWidth={px(0.6)} /> })}
      <polyline points={[at(0.1, 0), tip].map((p) => p.join(',')).join(' ')} fill="none" stroke={color} strokeWidth={px(1.2)} />
      <polyline points={[[tip[0] - dx * wing + nx / s.width * wing * 2 * 0.6, tip[1] - dz * wing + nz / s.width * wing * 2 * 0.6], tip, [tip[0] - dx * wing - nx / s.width * wing * 2 * 0.6, tip[1] - dz * wing - nz / s.width * wing * 2 * 0.6]].map((p) => p.join(',')).join(' ')} fill="none" stroke={color} strokeWidth={px(1.2)} />
      {on && <text x={at(len / 2, 0)[0]} y={at(len / 2, 0)[1]} textAnchor="middle" fill={color} fontSize={fontSize} stroke="#0f1115" strokeWidth={px(3)} paintOrder="stroke">
        {t('{n} marches de {rise} cm', { n: s.steps, rise: (s.rise * 100).toFixed(1) })}</text>}
    </g>
  )
}

function hitStair(s: Stair, p: Vec2) {
  const x = p[0] - s.from[0], z = p[1] - s.from[1]
  const along = x * s.dir[0] + z * s.dir[1], across = Math.abs(-x * s.dir[1] + z * s.dir[0])
  return along >= 0 && along <= s.steps * s.run && across <= s.width / 2
}

function hitItem(i: DesignItem, p: Vec2) {
  const e = CATALOG[i.catalog]
  if (!e) return false
  const c = Math.cos(-i.rotationY), s = Math.sin(-i.rotationY)
  const dx = p[0] - i.position[0], dz = p[1] - i.position[2]
  const lx = dx * c - dz * s, lz = dx * s + dz * c
  return Math.abs(lx) <= (e.size[0] * i.scale[0]) / 2 && Math.abs(lz) <= (e.size[2] * i.scale[2]) / 2
}
