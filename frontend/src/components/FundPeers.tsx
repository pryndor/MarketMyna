import { useEffect, useMemo, useState } from 'react'
import { getFundPeers, type FundPeerRow, type FundPeers as Peers, type FundRank } from '../api/listings'
import { cx } from '../lib/cx'
import { errorMessage, num, pct } from '../lib/format'
import InsightLoader from './InsightLoader'
import { Badge, Segmented } from './ui'

type Col = 'r1' | 'r3' | 'r5' | 'volatility' | 'drawdown' | 'sharpe' | 'similarity'

const COLS: Array<{ key: Col; label: string; hint: string; higher: boolean; fmt: (v: number) => string }> = [
  { key: 'r1', label: '1Y', hint: 'Return over the last year', higher: true, fmt: (v) => pct(v, 1) },
  { key: 'r3', label: '3Y', hint: 'Annualised return, last 3 years', higher: true, fmt: (v) => pct(v, 1) },
  { key: 'r5', label: '5Y', hint: 'Annualised return, last 5 years', higher: true, fmt: (v) => pct(v, 1) },
  { key: 'volatility', label: 'Volatility', hint: 'How much the NAV swings in a year (lower = steadier)', higher: false, fmt: (v) => `${num(v, 1)}%` },
  { key: 'drawdown', label: 'Worst fall', hint: 'Biggest peak-to-trough fall in 3 years', higher: true, fmt: (v) => `${num(v, 1)}%` },
  { key: 'sharpe', label: 'Sharpe', hint: 'Return above a 6.5% risk-free rate per unit of volatility', higher: true, fmt: (v) => num(v, 2) },
  { key: 'similarity', label: 'Moves like', hint: 'How closely its daily NAV moves with this fund (1 = identical)', higher: true, fmt: (v) => num(v, 2) },
]

const QUARTILE: Record<number, { label: string; tone: 'up' | 'accent' | 'warn' | 'down' }> = {
  1: { label: 'Top quartile', tone: 'up' },
  2: { label: '2nd quartile', tone: 'accent' },
  3: { label: '3rd quartile', tone: 'warn' },
  4: { label: 'Bottom quartile', tone: 'down' },
}

const SHOW = 10

/** Volatility quartile in words, the same scale as the fund header's Price swings tile. */
const SWINGS: Record<number, { label: string; dot: string }> = {
  1: { label: 'Low', dot: 'bg-up' },
  2: { label: 'Below average', dot: 'bg-accent' },
  3: { label: 'Above average', dot: 'bg-warn' },
  4: { label: 'High', dot: 'bg-down' },
}

type Period = 'm6' | 'r1' | 'r3' | 'r5'
const PERIODS: Array<{ key: Period; label: string; weeks: number; hint: string }> = [
  { key: 'm6', label: '6M', weeks: 26, hint: 'Return over the last 6 months' },
  { key: 'r1', label: '1Y', weeks: 52, hint: 'Return over the last year' },
  { key: 'r3', label: '3Y', weeks: 156, hint: 'Annualised return, last 3 years' },
  { key: 'r5', label: '5Y', weeks: 261, hint: 'Annualised return, last 5 years' },
]

/** The fund against the other schemes of its SEBI category and plan:
 * where it ranks, which funds it behaves like, and a sortable table. */
export default function FundPeers({ code, onOpen }: { code: string; onOpen?: (code: string, name: string) => void }) {
  const [data, setData] = useState<Peers | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [sort, setSort] = useState<Col>('r3')
  const [all, setAll] = useState(false)
  const [view, setView] = useState<'compact' | 'detailed'>('compact')
  const [period, setPeriod] = useState<Period>('r1')

  useEffect(() => {
    const controller = new AbortController()
    setData(null)
    setError(null)
    setAll(false)
    getFundPeers(code, controller.signal)
      .then(setData)
      .catch((err) => !controller.signal.aborted && setError(errorMessage(err)))
    return () => controller.abort()
  }, [code])

  const col = COLS.find((c) => c.key === sort)!
  const rows = useMemo(() => {
    if (!data) return []
    return [...data.rows].sort((a, b) => {
      const av = a[sort]
      const bv = b[sort]
      if (av == null) return 1
      if (bv == null) return -1
      return col.higher ? bv - av : av - bv
    })
  }, [data, sort, col])

  if (error) return <p className="text-xs text-faint">Competitors unavailable: {error}</p>
  if (!data)
    return (
      <InsightLoader
        className="min-h-40"
        steps={['Finding funds in the same category…', 'Reading each fund’s NAV history…', 'Ranking returns and risk…']}
      />
    )
  if (data.status !== 'ok' || data.rows.length < 2) return <p className="text-xs text-faint">No comparable funds found in this category.</p>

  const selfIndex = rows.findIndex((r) => r.is_self)
  const visible = all ? rows : rows.filter((_, i) => i < SHOW || i === selfIndex)

  return (
    <section className="space-y-4">
      <div>
        <h3 className="text-sm font-semibold">Competitors</h3>
        <p className="text-xs text-muted">
          {data.count} {data.category} funds ({data.plan} plan), one scheme per fund house
        </p>
      </div>

      {Object.values(data.ranks).some(Boolean) ? (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {COLS.filter((c) => c.key !== 'similarity').map((c) => (
            <RankTile key={c.key} label={c.label} hint={c.hint} rank={data.ranks[c.key as keyof Peers['ranks']] ?? null} fmt={c.fmt} />
          ))}
          {data.risk_rank_from && (
            <p className="col-span-full text-[11px] text-faint">
              This fund started recently, so volatility and drawdown ranks compare every fund from {data.risk_rank_from} only.
            </p>
          )}
        </div>
      ) : (
        <p className="rounded-lg bg-canvas px-3 py-2 text-xs text-muted">
          Too few funds with enough history in this category to rank it; the table below still compares them side by side.
        </p>
      )}

      {data.closest.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          <span className="text-muted">Moves most like:</span>
          {data.closest.map((c) => (
            <button
              key={c.code}
              type="button"
              disabled={!onOpen}
              onClick={() => onOpen?.(c.code, c.name)}
              className="rounded-md bg-raised px-2 py-1 text-fg enabled:hover:bg-accent-soft"
              title={`Daily NAV correlation ${num(c.similarity, 2)} over the last year`}
            >
              {shortName(c.name)} <span className="tabular text-faint">{num(c.similarity, 2)}</span>
            </button>
          ))}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <Segmented
          size="sm"
          value={view}
          onChange={(v) => setView(v as 'compact' | 'detailed')}
          options={[
            { value: 'compact', label: 'Compact' },
            { value: 'detailed', label: 'Detailed' },
          ]}
        />
        {view === 'compact' ? (
          <Segmented size="sm" value={period} onChange={(v) => setPeriod(v as Period)} options={PERIODS.map((p) => ({ value: p.key, label: p.label }))} />
        ) : (
          <Segmented size="sm" value={sort} onChange={(v) => setSort(v as Col)} options={COLS.map((c) => ({ value: c.key, label: c.label }))} />
        )}
      </div>

      {view === 'compact' ? (
        <CompactTable rows={data.rows} period={period} all={all} onOpen={onOpen} />
      ) : (
      <div className="overflow-x-auto">
        <table className="w-full min-w-[640px] text-sm">
          <thead>
            <tr className="text-start text-[11px] text-faint">
              <th className="py-1.5 pe-2 font-medium">#</th>
              <th className="py-1.5 pe-2 font-medium">Fund</th>
              {COLS.map((c) => (
                <th key={c.key} className={cx('py-1.5 pe-2 text-end font-medium', c.key === sort && 'text-fg')} title={c.hint}>
                  {c.label}
                </th>
              ))}
              {data.rows.some((r) => r.overlap != null) && <th className="py-1.5 text-end font-medium" title="Share of the portfolio held in common">Overlap</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {visible.map((r) => (
              <Row key={r.code} row={r} position={rows.indexOf(r) + 1} sort={sort} overlapCol={data.rows.some((x) => x.overlap != null)} onOpen={onOpen} />
            ))}
          </tbody>
        </table>
      </div>
      )}
      {rows.length > SHOW && (
        <button type="button" className="text-xs text-accent-fg hover:underline" onClick={() => setAll((v) => !v)}>
          {all ? `Show top ${SHOW}` : `Show all ${rows.length} funds`}
        </button>
      )}
      <p className="text-[12px] text-faint">
        From each fund's officially published NAV history. 3Y and 5Y are annualised; risk is measured over 3 years.
        Expense ratio is the plan's total yearly fee as published by AMFI. {data.note}
      </p>
    </section>
  )
}

/** Fund, price swings, return for the chosen period with its trend line, and
 * expense ratio. This fund first, then the rest by that return. */
function CompactTable({
  rows,
  period,
  all,
  onOpen,
}: {
  rows: FundPeerRow[]
  period: Period
  all: boolean
  onOpen?: (code: string, name: string) => void
}) {
  const p = PERIODS.find((x) => x.key === period)!
  const others = rows
    .filter((r) => !r.is_self)
    .sort((a, b) => (b[period] ?? -Infinity) - (a[period] ?? -Infinity))
  const self = rows.find((r) => r.is_self)
  const list = [...(self ? [self] : []), ...(all ? others : others.slice(0, SHOW - 1))]
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[560px] text-sm">
        <thead>
          <tr className="text-start text-[11px] text-faint">
            <th className="py-1.5 pe-2 font-medium">Fund</th>
            <th className="py-1.5 pe-2 font-medium" title="How much the NAV swings, against the category (our measure, not the SEBI riskometer)">
              Price swings
            </th>
            <th className="py-1.5 pe-2 text-end font-medium" title={p.hint}>
              Return {p.label}
            </th>
            <th className="py-1.5 pe-2 font-medium">
              <span className="sr-only">Trend</span>
            </th>
            <th className="py-1.5 text-end font-medium" title="Total expense ratio of this plan, % a year">
              Expense ratio
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {list.map((r) => {
            const v = r[period]
            const sw = r.swings ? SWINGS[r.swings] : null
            return (
              <tr key={r.code} className={cx(r.is_self && 'bg-accent-soft/60')}>
                <td className="max-w-[18rem] py-2 pe-2">
                  {r.is_self || !onOpen ? (
                    <span className={cx('block truncate', r.is_self && 'font-semibold')} title={r.name}>
                      {shortName(r.name)}
                      {r.is_self && <span className="ms-1.5 text-[11px] font-normal text-accent-fg">this fund</span>}
                    </span>
                  ) : (
                    <button type="button" className="block max-w-full truncate text-start hover:text-accent-fg" title={r.name} onClick={() => onOpen(r.code, r.name)}>
                      {shortName(r.name)}
                    </button>
                  )}
                </td>
                <td className="py-2 pe-2 text-xs whitespace-nowrap">
                  {sw ? (
                    <span className="inline-flex items-center gap-1.5">
                      <span className={cx('h-2 w-2 rounded-full', sw.dot)} />
                      {sw.label}
                    </span>
                  ) : (
                    <span className="text-faint">—</span>
                  )}
                </td>
                <td className={cx('tabular py-2 pe-2 text-end', v == null ? 'text-faint' : v >= 0 ? 'text-up' : 'text-down')}>
                  {v == null ? '—' : pct(v, 1)}
                </td>
                <td className="py-2 pe-2">
                  <Spark points={r.spark ?? []} weeks={p.weeks} />
                </td>
                <td className="tabular py-2 text-end">{r.ter == null ? <span className="text-faint">—</span> : `${num(r.ter, 2)}%`}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

/** Small NAV trend line over the chosen period; green when it ended higher. */
function Spark({ points, weeks }: { points: number[]; weeks: number }) {
  const part = points.slice(-weeks - 1)
  if (part.length < 3) return <span className="block h-6 w-24" />
  const lo = Math.min(...part)
  const hi = Math.max(...part)
  const span = hi - lo || 1
  const d = part.map((v, i) => `${((i / (part.length - 1)) * 96).toFixed(1)},${(22 - ((v - lo) / span) * 20).toFixed(1)}`).join(' ')
  const up = part[part.length - 1] >= part[0]
  return (
    <svg viewBox="0 0 96 24" className={cx('h-6 w-24', up ? 'text-up' : 'text-down')} aria-hidden="true">
      <polyline points={d} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  )
}

function shortName(name: string): string {
  return name.replace(/\s*-\s*(Direct|Regular)\b.*$/i, '').replace(/\s+Fund$/i, '')
}

function RankTile({ label, hint, rank, fmt }: { label: string; hint: string; rank: FundRank | null; fmt: (v: number) => string }) {
  const q = rank ? QUARTILE[rank.quartile] : null
  return (
    <div className="rounded-lg bg-canvas px-3 py-2" title={hint}>
      <div className="text-xs text-muted">{label}</div>
      {rank && q ? (
        <>
          <div className="mt-0.5 flex items-baseline gap-2">
            <span className="tabular text-sm font-semibold">
              #{rank.rank}
              <span className="text-xs font-normal text-faint"> of {rank.of}</span>
            </span>
            <Badge tone={q.tone}>{q.label}</Badge>
          </div>
          <div className="tabular text-[11px] text-faint">category median {fmt(rank.median)}</div>
        </>
      ) : (
        <div className="mt-0.5 text-sm text-faint">—</div>
      )}
    </div>
  )
}

function Row({
  row,
  position,
  sort,
  overlapCol,
  onOpen,
}: {
  row: FundPeerRow
  position: number
  sort: Col
  overlapCol: boolean
  onOpen?: (code: string, name: string) => void
}) {
  return (
    <tr className={cx(row.is_self && 'bg-accent-soft/60')}>
      <td className="tabular py-1.5 pe-2 text-xs text-faint">{position}</td>
      <td className="max-w-[16rem] py-1.5 pe-2">
        {row.is_self || !onOpen ? (
          <span className={cx('block truncate', row.is_self && 'font-semibold')} title={row.name}>
            {shortName(row.name)}
            {row.is_self && <span className="ms-1.5 text-[11px] font-normal text-accent-fg">this fund</span>}
          </span>
        ) : (
          <button type="button" className="block max-w-full truncate text-start hover:text-accent-fg" title={row.name} onClick={() => onOpen(row.code, row.name)}>
            {shortName(row.name)}
          </button>
        )}
        {row.r1 == null && row.since && (
          <span className="block text-[11px] text-faint">
            new fund · since {new Date(row.since).toLocaleDateString(undefined, { month: 'short', year: 'numeric' })}
          </span>
        )}
      </td>
      {COLS.map((c) => {
        const v = row[c.key]
        const tone =
          v == null ? 'text-faint' : c.key === 'r1' || c.key === 'r3' || c.key === 'r5' ? (v >= 0 ? 'text-up' : 'text-down') : ''
        return (
          <td key={c.key} className={cx('tabular py-1.5 pe-2 text-end', tone, c.key === sort && 'font-semibold')}>
            {v == null ? '—' : c.key === 'similarity' && row.is_self ? '—' : c.fmt(v)}
          </td>
        )
      })}
      {overlapCol && <td className="tabular py-1.5 text-end text-xs">{row.overlap == null ? '—' : `${num(row.overlap, 0)}%`}</td>}
    </tr>
  )
}
