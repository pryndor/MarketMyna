import { lazy, Suspense, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'
import { CardTag, useStockOpener, type CustomCardSpec, type FieldId, type StockRef } from '../../lib/customCards'
import { cx } from '../../lib/cx'
import { compact, marketCap, num, pct, price, signed, trendClass } from '../../lib/format'
import { useStockRows, type StockRow } from '../../lib/stockRows'
import { Alert, Card, CardBody, CardHeader, Skeleton } from '../ui'

const PinnedCard = lazy(() => import('./PinnedCard'))

/** Where the price sits in its 52-week range, 0 (low) to 100 (high). */
function rangePos(r: StockRow): number | null {
  if (r.price == null || r.high_52w == null || r.low_52w == null || r.high_52w <= r.low_52w) return null
  return Math.max(0, Math.min(100, ((r.price - r.low_52w) / (r.high_52w - r.low_52w)) * 100))
}

/** Sort value of a field (text sorts as text). */
function sortValue(r: StockRow, f: FieldId | 'symbol'): number | string | null {
  if (f === 'symbol') return r.symbol
  if (f === 'range52') return rangePos(r)
  const v = r[f as keyof StockRow]
  return typeof v === 'number' || typeof v === 'string' ? v : null
}

function FieldValue({ row, field }: { row: StockRow; field: FieldId }) {
  switch (field) {
    case 'price':
      return <>{price(row.price, row.currency)}</>
    case 'change_percent':
      return <span className={trendClass(row.change_percent)}>{pct(row.change_percent)}</span>
    case 'change':
      return <span className={trendClass(row.change)}>{signed(row.change)}</span>
    case 'shares':
      return <>{row.shares == null ? '—' : num(row.shares, Number.isInteger(row.shares) ? 0 : 3)}</>
    case 'value':
      return <>{price(row.value, row.currency)}</>
    case 'gain':
      return <span className={trendClass(row.gain)}>{signed(row.gain)}</span>
    case 'gain_percent':
      return <span className={trendClass(row.gain_percent)}>{pct(row.gain_percent)}</span>
    case 'weight':
      return <>{row.weight == null ? '—' : `${num(row.weight, 1)}%`}</>
    case 'range52': {
      const p = rangePos(row)
      if (p == null) return <>—</>
      return (
        <span className="inline-flex items-center gap-1.5" title={`${price(row.low_52w, row.currency)} - ${price(row.high_52w, row.currency)}`}>
          <span className="relative h-1.5 w-14 rounded-full bg-raised">
            <span className="absolute top-1/2 h-2.5 w-1 -translate-y-1/2 rounded-sm bg-accent" style={{ left: `calc(${p}% - 2px)` }} />
          </span>
          <span className="tabular text-xs text-muted">{Math.round(p)}%</span>
        </span>
      )
    }
    case 'high_52w':
      return <>{price(row.high_52w, row.currency)}</>
    case 'low_52w':
      return <>{price(row.low_52w, row.currency)}</>
    case 'market_cap':
      return <>{marketCap(row.market_cap, row.currency)}</>
    case 'sector':
      return <span className="text-muted">{row.sector ?? '—'}</span>
    case 'volume':
      return <>{compact(row.volume)}</>
  }
}

function useOpen() {
  const opener = useStockOpener()
  const navigate = useNavigate()
  return (s: StockRef) =>
    opener ? opener(s) : navigate(`/analyze?symbol=${encodeURIComponent(s.symbol)}&market=${encodeURIComponent(s.market)}`)
}

function StockList({ rows, fields }: { rows: StockRow[]; fields: FieldId[] }) {
  const { t } = useTranslation('app')
  const open = useOpen()
  const [sort, setSort] = useState<{ by: FieldId | 'symbol'; desc: boolean } | null>(null)
  const shown = sort
    ? [...rows].sort((a, b) => {
        const x = sortValue(a, sort.by)
        const y = sortValue(b, sort.by)
        if (x == null || y == null) return x == null && y == null ? 0 : x == null ? 1 : -1
        const c = typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y))
        return sort.desc ? -c : c
      })
    : rows
  const head = (f: FieldId | 'symbol', label: string, start = false) => (
    <th key={f} scope="col" className={cx('whitespace-nowrap px-3 py-2 font-medium', start ? 'text-start' : 'text-end')}>
      <button
        type="button"
        onClick={() => setSort((s) => (s?.by === f ? { by: f, desc: !s.desc } : { by: f, desc: f !== 'symbol' }))}
        className="inline-flex items-center gap-1 hover:text-fg"
      >
        {label}
        {sort?.by === f && <span aria-hidden>{sort.desc ? '▼' : '▲'}</span>}
      </button>
    </th>
  )
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="text-xs text-faint">
          <tr className="border-b border-line">
            {head('symbol', t('cards.stock'), true)}
            {fields.map((f) => head(f, t(`cards.field.${f}`)))}
          </tr>
        </thead>
        <tbody>
          {shown.map((r) => (
            <tr
              key={r.key}
              onClick={() => open({ symbol: r.symbol, market: r.market, name: r.name })}
              className="cursor-pointer border-b border-line/60 last:border-0 hover:bg-raised"
            >
              <td className="max-w-[14rem] px-3 py-2">
                <span className="block font-mono text-sm font-semibold">{r.symbol}</span>
                <span className="block truncate text-xs text-faint">{r.name}</span>
              </td>
              {fields.map((f) => (
                <td key={f} className="tabular whitespace-nowrap px-3 py-2 text-end">
                  <FieldValue row={r} field={f} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function StockTiles({ rows, fields }: { rows: StockRow[]; fields: FieldId[] }) {
  const { t } = useTranslation('app')
  const open = useOpen()
  const lines = fields.filter((f) => f !== 'change_percent')
  return (
    <div className="grid grid-cols-1 gap-3 @md:grid-cols-2 @3xl:grid-cols-3 @5xl:grid-cols-4">
      {rows.map((r) => (
        <button
          key={r.key}
          type="button"
          onClick={() => open({ symbol: r.symbol, market: r.market, name: r.name })}
          className="rounded-lg border border-line bg-canvas p-3 text-start hover:border-accent"
        >
          <span className="flex items-baseline justify-between gap-2">
            <span className="font-mono text-sm font-semibold">{r.symbol}</span>
            <span className={cx('tabular text-sm font-medium', trendClass(r.change_percent))}>{pct(r.change_percent)}</span>
          </span>
          <span className="block truncate text-xs text-faint">{r.name}</span>
          <span className="mt-2 grid gap-0.5 text-xs">
            {lines.map((f) => (
              <span key={f} className="flex justify-between gap-2">
                <span className="text-faint">{t(`cards.field.${f}`)}</span>
                <span className="tabular truncate">
                  <FieldValue row={r} field={f} />
                </span>
              </span>
            ))}
          </span>
        </button>
      ))}
    </div>
  )
}

function StocksCard({ spec }: { spec: CustomCardSpec }) {
  const { t } = useTranslation('app')
  const { rows, loaded, error } = useStockRows(spec.source)
  const src = spec.source
  const from =
    src?.kind === 'portfolio'
      ? t('cards.fromPortfolio', { name: src.name })
      : src?.kind === 'watchlist'
        ? t('cards.fromWatchlist', { name: src.name })
        : t('cards.fromPicked')
  const fields = spec.fields?.length ? spec.fields : ['price' as const, 'change_percent' as const]
  return (
    <Card>
      <CardHeader
        title={spec.title}
        description={loaded ? `${from} · ${t('cards.count', { count: rows.length })}` : from}
      />
      <CardBody className={spec.kind === 'list' ? 'p-0' : undefined}>
        {error && !loaded ? (
          <div className="p-4">
            <Alert tone="down">{error}</Alert>
          </div>
        ) : !loaded ? (
          <div className="space-y-2 p-4">
            <Skeleton className="h-6 w-full" />
            <Skeleton className="h-6 w-full" />
            <Skeleton className="h-6 w-2/3" />
          </div>
        ) : !rows.length ? (
          <p className="p-4 text-sm text-muted">{t('cards.noStocks')}</p>
        ) : spec.kind === 'list' ? (
          <StockList rows={rows} fields={fields} />
        ) : (
          <StockTiles rows={rows} fields={fields} />
        )}
      </CardBody>
    </Card>
  )
}

/** A card the user made (see lib/customCards). */
export default function CustomCard({ spec }: { spec: CustomCardSpec }) {
  if (spec.kind !== 'stock') return <StocksCard spec={spec} />
  if (!spec.stock || !spec.pin) return null
  return (
    <CardTag.Provider value={spec.stock.symbol}>
      <Suspense
        fallback={
          <Card>
            <CardBody>
              <Skeleton className="h-40 w-full" />
            </CardBody>
          </Card>
        }
      >
        <PinnedCard stock={spec.stock} pin={spec.pin} />
      </Suspense>
    </CardTag.Provider>
  )
}

