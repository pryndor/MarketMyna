import { useEffect, useState } from 'react'
import { Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, YAxis } from 'recharts'
import { getDiscovery, getRotation, searchListings, type Rotation, type SectorMove } from '../api/listings'
import { cx } from '../lib/cx'
import { num, pct, trendClass } from '../lib/format'
import { rotationQuadrants } from './RotationChart'
import { Card, CardBody, CardHeader, Skeleton } from './ui'

// This stock's sector from Market pulse (today's move, breadth) and Sector
// rotation (weekly strength against the index), as its own card on Analyze.
// Same sector baskets as the Markets page (the listings' broad category).
// Each part shows as soon as its own request answers (the weekly strength
// can take longer), and the card keeps its size while it loads, so nothing
// jumps; a stock with no sector reading says so instead of vanishing.

const MARKETS = ['india', 'us', 'china_a', 'hong_kong', 'crypto']

type Load<T> = { state: 'loading' } | { state: 'done'; value: T } | { state: 'failed' }

export default function SectorStrip({ symbol, market }: { symbol: string; market: string }) {
  const base = symbol.replace(/\.(NS|BO)$/i, '').toUpperCase()
  const key = `${base}:${market}`
  const [shown, setShown] = useState(key)
  const [category, setCategory] = useState<Load<string | null>>({ state: 'loading' })
  const [pulse, setPulse] = useState<Load<SectorMove[]>>({ state: 'loading' })
  const [rotation, setRotation] = useState<Load<Rotation>>({ state: 'loading' })
  if (shown !== key) {
    // Another stock: start over (during render, so no stale card flashes).
    setShown(key)
    setCategory({ state: 'loading' })
    setPulse({ state: 'loading' })
    setRotation({ state: 'loading' })
  }
  const supported = MARKETS.includes(market)

  useEffect(() => {
    if (!supported) return
    let cancelled = false
    const done = <T,>(set: (v: Load<T>) => void) => ({
      ok: (value: T) => !cancelled && set({ state: 'done', value }),
      fail: () => !cancelled && set({ state: 'failed' }),
    })
    const c = done(setCategory)
    if (market === 'crypto') c.ok(null)
    else
      searchListings(base, market, 'all', 5)
        .then((rows) => c.ok(rows.find((r) => r.symbol.toUpperCase() === base)?.category ?? null))
        .catch(c.fail)
    const p = done(setPulse)
    getDiscovery(market, 500)
      .then((d) => p.ok(d.sectors))
      .catch(p.fail)
    const r = done(setRotation)
    getRotation(market).then(r.ok).catch(r.fail)
    return () => {
      cancelled = true
    }
  }, [base, market, supported])

  if (!supported) return null

  const rot = rotation.state === 'done' ? rotation.value : null
  const cat = category.state === 'done' ? category.value : null
  // Crypto groups (and a stock missing a category) are found by membership.
  const sector =
    rot?.sectors.find((s) => cat && s.sector === cat) ?? rot?.sectors.find((s) => s.members.some((m) => m.toUpperCase() === base))
  const name = cat ?? sector?.sector ?? null
  const today = pulse.state === 'done' && name ? (pulse.value.find((s) => s.sector === name) ?? null) : null
  const settled = category.state !== 'loading' && rotation.state !== 'loading'
  const nothing = settled && !name

  const bench = rot?.benchmark.name ?? 'the index'
  const quad = sector ? rotationQuadrants(bench)[sector.quadrant] : null
  const points = sector?.tail.map((p) => ({ week: p.week, strength: p.ratio })) ?? []
  const chart = sector && points.length >= 2

  return (
    <Card id="section-sector" section="Sector">
      <CardHeader
        title={name ? `Sector · ${name}` : 'Sector'}
        description={quad ? undefined : 'How this stock’s sector is moving'}
        actions={
          quad && (
            <span className={cx('text-xs font-semibold', quad.className)} title={quad.note}>
              {quad.label}
            </span>
          )
        }
      />
      <CardBody className="space-y-2">
        {nothing ? (
          <p className="text-sm text-muted">No sector reading for this stock.</p>
        ) : (
          <>
            <div className="flex flex-wrap items-baseline gap-x-5 gap-y-1 text-xs">
              <span className="text-muted">
                Today{' '}
                {pulse.state === 'loading' || (!name && !settled) ? (
                  <Skeleton className="inline-block h-3.5 w-24 align-middle" />
                ) : (
                  <>
                    <span className={cx('tabular font-semibold', trendClass(today?.change_percent))}>
                      {today?.change_percent != null ? pct(today.change_percent) : '—'}
                    </span>
                    {today && (
                      <span className="text-faint">
                        {' '}
                        · {today.advancers} up, {today.decliners} down
                      </span>
                    )}
                  </>
                )}
              </span>
              <span className="text-muted">
                4 weeks{' '}
                {rotation.state === 'loading' ? (
                  <Skeleton className="inline-block h-3.5 w-12 align-middle" />
                ) : (
                  <span className={cx('tabular font-semibold', trendClass(sector?.return_4w))}>
                    {sector?.return_4w != null ? pct(sector.return_4w) : '—'}
                  </span>
                )}
              </span>
            </div>
            {/* Fixed height, so the card doesn't move when the line arrives. */}
            <div className="flex h-12 items-center gap-3">
              {rotation.state === 'loading' ? (
                <Skeleton className="h-10 w-full" />
              ) : chart ? (
                <>
                  <div className="h-12 min-w-0 flex-1">
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={points} margin={{ top: 4, right: 4, bottom: 4, left: 4 }}>
                        <YAxis hide domain={['auto', 'auto']} />
                        <ReferenceLine y={100} stroke="var(--color-line-strong)" strokeDasharray="4 4" />
                        <Tooltip
                          formatter={(v) => [num(Number(v), 1), 'Strength vs index']}
                          labelFormatter={(_, p) => (p?.[0]?.payload as { week?: string } | undefined)?.week ?? ''}
                          contentStyle={{ background: 'var(--color-raised)', border: '1px solid var(--color-line-strong)', borderRadius: 8, fontSize: 12 }}
                        />
                        <Line type="monotone" dataKey="strength" stroke="var(--color-accent)" strokeWidth={2} dot={false} />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                  <div className="shrink-0 text-end">
                    <div className={cx('tabular text-sm font-semibold', trendClass(sector.ratio - 100))}>{num(sector.ratio, 1)}</div>
                    <div className="text-[11px] text-faint">vs {bench} (100)</div>
                  </div>
                </>
              ) : (
                <p className="text-xs text-faint">Weekly strength against the index isn’t available for this sector right now.</p>
              )}
            </div>
            {chart && (
              <p className="text-[11px] text-faint">
                The sector’s weekly strength against the {bench}, up to {rot?.as_of}: above the dashed line it is beating the
                index. A description of the sector, not advice.
              </p>
            )}
          </>
        )}
      </CardBody>
    </Card>
  )
}
