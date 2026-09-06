import { useMemo, useRef, useState } from 'react'
import { useStore, centroid } from '../store/useStore'
import { CATALOG } from '../lib/catalog'
import { placeOpenings, polyArea, wallAngle, wallLength } from '../lib/geometry'
import type { DesignItem } from '../lib/types'

/** 2D plan of the current level (SVG). Furniture can be dragged here; click a room to teleport. */
export function PlanView({ mini = false }: { mini?: boolean }) {
  const plan = useStore((s) => s.plan)
  const levelId = useStore((s) => s.levelId)
  const items = useStore((s) => s.design.items)
  const overrides = useStore((s) => s.design.rooms)
  const selectedId = useStore((s) => s.selectedId)
  const select = useStore((s) => s.select)
  const updateItem = useStore((s) => s.updateItem)
  const teleport = useStore((s) => s.teleport)
  const placing = useStore((s) => s.placing)
  const addItem = useStore((s) => s.addItem)
  const svg = useRef<SVGSVGElement>(null)
  const [drag, setDrag] = useState<{ id: string; ox: number; oz: number; sx: number; sy: number } | null>(null)
  const level = plan?.levels.find((l) => l.id === levelId)
  const pad = 1.5
  const view = useMemo(() => {
    if (!plan) return { x: 0, y: 0, w: 10, h: 10 }
    const xs = plan.levels.flatMap((l) => l.rooms.flatMap((r) => r.polygon.map((p) => p[0])))
    const ys = plan.levels.flatMap((l) => l.rooms.flatMap((r) => r.polygon.map((p) => p[1])))
    const x0 = Math.min(...xs) - pad, y0 = Math.min(...ys) - pad
    return { x: x0, y: y0, w: Math.max(...xs) + pad - x0, h: Math.max(...ys) + pad - y0 }
  }, [plan])
  if (!plan || !level) return null

  const toPlan = (e: React.PointerEvent): [number, number] => {
    const r = svg.current!.getBoundingClientRect()
    const scale = Math.min(r.width / view.w, r.height / view.h)
    const ox = (r.width - view.w * scale) / 2, oy = (r.height - view.h * scale) / 2
    return [view.x + (e.clientX - r.left - ox) / scale, view.y + (e.clientY - r.top - oy) / scale]
  }
  const levelItems = items.filter((i) => i.level === level.id)

  return (
    <svg ref={svg} viewBox={`${view.x} ${view.y} ${view.w} ${view.h}`} className="w-full h-full select-none" style={{ touchAction: 'none' }}
      onPointerMove={(e) => {
        if (!drag) return
        const [px, pz] = toPlan(e)
        updateItem(drag.id, { position: [drag.ox + (px - drag.sx), level.elevation, drag.oz + (pz - drag.sy)] })
      }}
      onPointerUp={() => setDrag(null)}
      onPointerDown={(e) => {
        if (mini) return
        if (placing) { const [px, pz] = toPlan(e); addItem(placing, [px, level.elevation, pz]); useStore.setState({ placing: null }); return }
        select(null)
      }}>
      <defs>
        <pattern id="grid" width="1" height="1" patternUnits="userSpaceOnUse"><path d="M 1 0 L 0 0 0 1" fill="none" stroke="#2a2f3a" strokeWidth="0.02" /></pattern>
      </defs>
      <rect x={view.x} y={view.y} width={view.w} height={view.h} fill="url(#grid)" />
      {level.rooms.map((r) => {
        const o = overrides[r.id] ?? {}
        const c = centroid(r.polygon)
        const area = polyArea(r.polygon)
        return (
          <g key={r.id} onPointerDown={(e) => { if (mini || placing) return; e.stopPropagation(); if (e.detail === 2) teleport(level.id, [c[0], level.elevation + 1.62, c[1]], Math.PI) }}
            onDoubleClick={() => teleport(level.id, [c[0], level.elevation + 1.62, c[1]], Math.PI)}>
            <polygon points={r.polygon.map((p) => p.join(',')).join(' ')} fill={r.type === 'outdoor' ? '#2b3140' : '#22262f'} stroke="#3a4150" strokeWidth="0.03" />
            {!mini && <text x={c[0]} y={c[1] - 0.15} fontSize="0.28" fill="#dfe3ea" textAnchor="middle" fontWeight="600">{o.name ?? r.name}</text>}
            {!mini && <text x={c[0]} y={c[1] + 0.2} fontSize="0.2" fill="#9aa3b2" textAnchor="middle">{area.toFixed(1)} m²</text>}
          </g>
        )
      })}
      {level.walls.map((w) => {
        const L = wallLength(w), a = -wallAngle(w) * 180 / Math.PI
        const c = [(w.from[0] + w.to[0]) / 2, (w.from[1] + w.to[1]) / 2]
        return <rect key={w.id} x={c[0] - L / 2} y={c[1] - w.thickness / 2} width={L} height={w.thickness} fill="#c9ccd3" transform={`rotate(${a} ${c[0]} ${c[1]})`} />
      })}
      {level.walls.flatMap((w) => placeOpenings(w, level.openings, 0).map((p) => {
        const a = -p.rotY * 180 / Math.PI
        const win = p.opening.type === 'window' || p.opening.type === 'glassblock'
        return <rect key={p.opening.id} x={p.center[0] - p.opening.width / 2} y={p.center[2] - p.thickness / 2} width={p.opening.width} height={p.thickness}
          fill={win ? '#4fb3ff' : '#22262f'} transform={`rotate(${a} ${p.center[0]} ${p.center[2]})`} />
      }))}
      {(level.stairs ?? []).map((s) => (
        <g key={s.id}>
          {Array.from({ length: s.steps }, (_, i) => {
            const cx = s.from[0] + s.dir[0] * s.run * (i + 0.5), cz = s.from[1] + s.dir[1] * s.run * (i + 0.5)
            const a = Math.atan2(s.dir[1], s.dir[0]) * 180 / Math.PI
            return <rect key={i} x={cx - s.run / 2} y={cz - s.width / 2} width={s.run} height={s.width} fill="none" stroke="#8a93a3" strokeWidth="0.02" transform={`rotate(${a} ${cx} ${cz})`} />
          })}
        </g>
      ))}
      {levelItems.map((it) => <ItemFootprint key={it.id} item={it} selected={it.id === selectedId} mini={mini}
        onDown={(e) => { if (mini) return; e.stopPropagation(); select(it.id); const [px, pz] = toPlan(e); setDrag({ id: it.id, ox: it.position[0], oz: it.position[2], sx: px, sy: pz }) }} />)}
      <PlayerMarker />
    </svg>
  )
}

function ItemFootprint({ item, selected, mini, onDown }: { item: DesignItem; selected: boolean; mini: boolean; onDown: (e: React.PointerEvent) => void }) {
  const e = CATALOG[item.catalog]
  if (!e) return null
  const w = e.size[0] * item.scale[0], d = e.size[2] * item.scale[2]
  const a = -item.rotationY * 180 / Math.PI
  return (
    <g transform={`translate(${item.position[0]} ${item.position[2]}) rotate(${a})`} onPointerDown={onDown} style={{ cursor: mini ? 'default' : 'move' }}>
      <rect x={-w / 2} y={-d / 2} width={w} height={d} rx={0.05} fill={item.color ?? e.color} fillOpacity={0.85} stroke={selected ? '#f5b942' : '#111'} strokeWidth={selected ? 0.06 : 0.02} />
      {!mini && <text y={0.07} fontSize="0.18" fill="#111" textAnchor="middle" fontWeight="700">{(item.name ?? e.name).slice(0, 14)}</text>}
    </g>
  )
}

function PlayerMarker() {
  const spawn = useStore((s) => s.spawn)
  const mode = useStore((s) => s.mode)
  if (!spawn || mode === 'tour') return null
  return <circle cx={spawn.position[0]} cy={spawn.position[2]} r={0.18} fill="#f5b942" stroke="#111" strokeWidth={0.03} />
}
