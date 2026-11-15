import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { analyzeLink, type Listing } from '../api/listings'
import { getHistory } from '../api/stocks'
import { cx } from '../lib/cx'
import { ETHICAL_BADGE } from '../lib/ethical'
import { compact, marketCap, pct, price, trendClass } from '../lib/format'
import LineChart from './LineChart'
import RangeBar from './RangeBar'
import { Icon, Skeleton } from './ui'
import WatchButton from './WatchButton'

/** Markets row click: a summary on the right
 * while the list stays put - live price, key numbers, 1-year line, Watch
 * and "Open full analysis". On wide screens the page moves
 * aside (index.css html[data-dock]); narrower it lies on top. Esc closes,
 * ↑ / ↓ step through the rows (the parent passes onStep). */
export default function QuickView({
  row,
  onClose,
  onStep,
}: {
  row: Listing
  onClose: () => void
  onStep?: (delta: 1 | -1) => void
}) {
  const { t } = useTranslation('markets')
  const [chart, setChart] = useState<{ points: { date: string; close: number }[]; failed: boolean } | null>(null)

  useEffect(() => {
    document.documentElement.dataset.dock = 'open'
    return () => {
      delete document.documentElement.dataset.dock
    }
  }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLElement && ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)
      if (e.key === 'Escape') onClose()
      else if (!typing && onStep && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
        e.preventDefault()
        onStep(e.key === 'ArrowDown' ? 1 : -1)
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose, onStep])

  // The 1-year line of daily closes. (The parent keys this panel by row, so a
  // new row starts with chart = null.)
  useEffect(() => {
    let cancelled = false
    getHistory(row.symbol, row.market, '1y', '1d')
      .then((rows) => {
        if (cancelled) return
        const keys = rows.length ? Object.keys(rows[0]) : []
        const dateKey = keys.find((k) => /date|time|index/i.test(k))
        const closeKey = keys.find((k) => k.toLowerCase() === 'close')
        const points =
          dateKey && closeKey
            ? rows
                .map((r) => ({ date: String(r[dateKey]).slice(0, 10), close: Number(r[closeKey]) }))
                .filter((p) => Number.isFinite(p.close))
            : []
        setChart({ points, failed: false })
      })
      .catch(() => !cancelled && setChart({ points: [], failed: true }))
    return () => {
      cancelled = true
    }
  }, [row.symbol, row.market])

  const facts: [string, string][] = [
    [t('stockPage.marketCap'), marketCap(row.market_cap, row.currency)],
    [t('stockPage.volume'), compact(row.volume)],
    [t('stockPage.sector'), row.sector || row.category || '—'],
    [t('stockPage.exchange'), row.exchange || '—'],
  ]

  return (
    <aside
      aria-label={t('quickView.label', { symbol: row.symbol })}
      className="fixed inset-y-0 end-0 z-40 flex w-full flex-col border-s border-line bg-surface shadow-2xl sm:w-[400px]"
    >
      <header className="flex items-start gap-2 border-b border-line px-4 py-3">
        <div className="min-w-0">
          <h2 className="truncate text-sm font-semibold" title={row.name}>
            {row.name}
          </h2>
          <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-muted">
            <span className="font-mono">{row.symbol}</span>
            {row.shariah && (
              <span className={cx('rounded px-1 text-[12px] font-medium', ETHICAL_BADGE[row.shariah])} title={row.shariah_reason}>
                {t(`badge.${row.shariah}`)}
              </span>
            )}
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label={t('quickView.close')}
          title={t('quickView.close')}
          className="ms-auto grid h-8 w-8 shrink-0 place-items-center rounded-md text-faint hover:bg-raised hover:text-fg"
        >
          <Icon name="x" className="h-4 w-4" />
        </button>
      </header>

      <div className="flex-1 space-y-5 overflow-y-auto px-4 py-4">
        <div className="flex items-baseline justify-between gap-3">
          <span className="tabular text-2xl font-semibold tracking-tight">{price(row.price, row.currency)}</span>
          <span className={cx('tabular text-sm font-medium', trendClass(row.change_percent))}>{pct(row.change_percent)}</span>
        </div>

        <dl className="grid grid-cols-2 gap-3">
          {facts.map(([label, value]) => (
            <div key={label} className="min-w-0 rounded-lg border border-line px-3 py-2">
              <dt className="text-xs text-muted">{label}</dt>
              <dd className="tabular mt-0.5 line-clamp-2 text-sm font-medium break-words" title={value}>
                {value}
              </dd>
            </div>
          ))}
          <div className="col-span-2 rounded-lg border border-line px-3 py-2">
            <dt className="text-xs text-muted">{t('stockPage.range')}</dt>
            <dd className="mt-1">
              <RangeBar low={row.low_52w} high={row.high_52w} value={row.price} />
            </dd>
          </div>
        </dl>

        <section>
          <h3 className="text-xs font-semibold text-muted">{t('stockPage.chartTitle')}</h3>
          <div className="mt-2">
            {chart == null ? (
              <Skeleton className="h-56 w-full" />
            ) : chart.points.length > 1 ? (
              <LineChart points={chart.points} currency={row.currency ?? null} />
            ) : (
              <p className="py-10 text-center text-xs text-muted">{chart.failed ? t('stockPage.chartBusy') : t('stockPage.chartEmpty')}</p>
            )}
          </div>
        </section>

      </div>

      <footer className="flex items-center gap-2 border-t border-line px-4 py-3">
        <WatchButton item={{ symbol: row.symbol, market: row.market, type: row.type, name: row.name }} />
        {onStep && <span className="hidden text-[11px] text-faint sm:inline">{t('quickView.keys')}</span>}
        <Link
          to={analyzeLink(row)}
          className="ms-auto inline-flex items-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 text-sm font-medium text-white hover:opacity-90"
        >
          {t('quickView.open')} <span className="inline-block rtl:-scale-x-100">→</span>
        </Link>
      </footer>
    </aside>
  )
}
