import { price } from '../lib/format'

/** A light 1-year line (no chart library on a public page): low / high and the first / last date. */
export default function LineChart({ points, currency }: { points: { date: string; close: number }[]; currency: string | null }) {
  const W = 800
  const H = 220
  const values = points.map((p) => p.close)
  const lo = Math.min(...values)
  const hi = Math.max(...values)
  const span = hi - lo || 1
  const x = (i: number) => (i / (points.length - 1)) * W
  const y = (v: number) => H - ((v - lo) / span) * (H - 8) - 4
  const line = points.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.close).toFixed(1)}`).join(' ')
  const up = values[values.length - 1] >= values[0]
  const color = up ? 'var(--color-up)' : 'var(--color-down)'
  return (
    <figure>
      <div className="relative">
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="h-56 w-full" role="img" aria-label={`${points[0].date} – ${points[points.length - 1].date}`}>
          <path d={`${line} L${W},${H} L0,${H} Z`} fill={color} fillOpacity={0.08} />
          <path d={line} fill="none" stroke={color} strokeWidth={1.8} vectorEffect="non-scaling-stroke" />
        </svg>
        <span className="tabular absolute top-0 end-0 rounded bg-surface/80 px-1 text-[11px] text-faint">{price(hi, currency)}</span>
        <span className="tabular absolute bottom-0 end-0 rounded bg-surface/80 px-1 text-[11px] text-faint">{price(lo, currency)}</span>
      </div>
      <figcaption className="tabular mt-1 flex justify-between text-[11px] text-faint">
        <span>{points[0].date}</span>
        <span>{points[points.length - 1].date}</span>
      </figcaption>
    </figure>
  )
}
