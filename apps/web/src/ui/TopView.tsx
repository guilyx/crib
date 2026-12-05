import { memo } from 'react'
import type { CatalogEntry } from '../lib/catalog'

/** A catalog piece seen from above, as a floor plan draws furniture: each part's footprint,
 *  lowest first, so the seat sits on the frame and the pillow on the bed. Units are metres,
 *  centred on the piece, so it drops straight into the plan. */
export const TopViewParts = memo(function TopViewParts({ entry, color, opacity = 1, stroke }: { entry: CatalogEntry; color?: string; opacity?: number; stroke?: number }) {
  const parts = [...entry.parts].sort((a, b) => a.pos[1] + a.size[1] / 2 - (b.pos[1] + b.size[1] / 2))
  const sw = stroke ?? Math.max(entry.size[0], entry.size[2]) / 60
  return (
    <g opacity={opacity} stroke="rgba(15,17,21,0.45)" strokeWidth={sw}>
      {parts.map((p, i) => {
        const fill = p.tint ? (color ?? entry.color) : (p.color ?? entry.color)
        return p.kind === 'cyl'
          ? <ellipse key={i} cx={p.pos[0]} cy={p.pos[2]} rx={p.size[0]} ry={p.size[2]} fill={fill} />
          : <rect key={i} x={p.pos[0] - p.size[0] / 2} y={p.pos[2] - p.size[2] / 2} width={p.size[0]} height={p.size[2]} fill={fill} rx={Math.min(p.size[0], p.size[2]) * 0.08} />
      })}
    </g>
  )
})

/** The same drawing as a fixed-size icon, for the catalog. */
export function TopViewIcon({ entry, size = 44 }: { entry: CatalogEntry; size?: number }) {
  const [w, , d] = entry.size
  const m = Math.max(w, d) * 0.12 // margin, so thin pieces don't touch the edge
  return (
    <svg width={size} height={size} viewBox={`${-w / 2 - m} ${-d / 2 - m} ${w + 2 * m} ${d + 2 * m}`} preserveAspectRatio="xMidYMid meet" aria-hidden>
      <TopViewParts entry={entry} />
    </svg>
  )
}
