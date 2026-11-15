import { useContext, useMemo } from 'react'
import { Link } from 'react-router-dom'
import { analyzeLink, getHotStocks, type HotBoard } from '../api/listings'
import { cx } from '../lib/cx'
import { pct, price, relativeTime, trendClass } from '../lib/format'
import { InsightActive, liveEvery, useInsight } from '../lib/insight'
import { useLiveLists } from '../lib/liveQuotes'
import type { Section } from '../lib/section'
import CardBoard, { type BoardItem } from './CardBoard'
import InsightLive from './InsightLive'
import InsightLoader from './InsightLoader'
import { Button, Card, CardHeader, ScrollBox } from './ui'

const COPY: Record<Section, { title: string; loading: string[] }> = {
  trader: {
    title: 'Hot for trading',
    loading: ['Ranking today’s biggest moves…', 'Measuring trading activity…', 'Checking 52-week highs and lows…'],
  },
  investor: {
    title: 'Trending for investors',
    loading: [
      'Reading fundamentals for the largest stocks…',
      'Comparing valuations within each sector…',
      'Matching quality with where price sits in its range…',
      'Checking what mutual funds added…',
    ],
  },
}

/** Hot stocks for the login area: today's tradeable moves for traders,
 * businesses being re-priced (with fundamentals behind them) for investors. */
export default function HotStocks({ market, area }: { market: string; area: Section }) {
  // Trader boards are re-ranked on live prices; investor boards keep their
  // picks (fundamentals) but show live prices.
  const { data, error, at, reload } = useInsight(
    (signal) => getHotStocks(market, area, signal),
    [market, area],
    liveEvery(area === 'trader' ? 15_000 : 30_000),
  )
  // Picks come from the server; prices on screen tick every second from the
  // same feed as the listings table (one poll for all the cards).
  const onScreen = useContext(InsightActive)
  const lists = useMemo(() => data?.boards.map((b) => b.rows) ?? [], [data])
  const ticking = useLiveLists(lists, onScreen)

  const copy = COPY[area]
  if (error) return <Card><p className="px-4 py-4 text-sm text-down">{error}</p></Card>
  if (!data) return <Card><InsightLoader className="min-h-56" steps={copy.loading} /></Card>

  // Each list (Quality on a dip, Earnings momentum, ...) is its own card.
  const items: BoardItem[] = data.boards.map((b) => ({
    id: b.key,
    title: b.title,
    node: <BoardCard board={b} rows={b.rows.map(ticking.live)} flash={ticking.flash} area={area} />,
  }))

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-base font-semibold">{copy.title}</h2>
          <p className="text-xs text-muted">
            {data.universe}
            {area === 'investor' && data.as_of ? ` · fundamentals ${relativeTime(data.as_of)}` : ''}
            {area === 'trader' && !data.live?.live && data.as_of ? ` · prices ${relativeTime(data.as_of)}` : ''} · facts, not advice
          </p>
          <InsightLive live={data.live} at={at} ticking={ticking.status.updated} />
        </div>
        {area === 'trader' && (
          <Button variant="ghost" size="sm" icon="refresh" onClick={reload}>
            Refresh
          </Button>
        )}
      </div>
      <CardBoard board={`markets.hot.${area}`} items={items} />
    </div>
  )
}

function BoardCard({
  board,
  rows,
  flash,
  area,
}: {
  board: HotBoard
  rows: HotBoard['rows']
  flash: (r: HotBoard['rows'][number]) => string
  area: Section
}) {
  return (
    <Card className="overflow-hidden">
      <CardHeader
        title={board.title}
        description={board.description}
        actions={
          <span
            className={cx(
              'tabular rounded px-1.5 py-0.5 text-[11px] font-medium',
              rows.length ? (area === 'investor' ? 'bg-up-soft text-up' : 'bg-accent-soft text-accent-fg') : 'text-faint',
            )}
            title={`${rows.length} stocks`}
          >
            {rows.length}
          </span>
        }
      />
      <div className="px-4 py-2">
        <BoardTable board={board} rows={rows} flash={flash} />
      </div>
    </Card>
  )
}

function BoardTable({ board, rows, flash }: { board: HotBoard; rows: HotBoard['rows']; flash: (r: HotBoard['rows'][number]) => string }) {
  if (rows.length === 0) {
    return <p className="py-6 text-center text-sm text-muted">{board.note ?? 'Nothing on this board right now.'}</p>
  }
  return (
    <ScrollBox className="pe-1">
      <table className="w-full text-sm">
        <tbody className="divide-y divide-line">
          {rows.map((r) => (
            <tr key={r.symbol}>
              <td className="w-full max-w-0 py-2 pe-3">
                <div className="flex items-baseline gap-2">
                  <Link to={analyzeLink(r)} className="font-mono text-sm hover:text-accent-fg">
                    {r.symbol}
                  </Link>
                  <span className="truncate text-[12px] text-faint">{r.name}</span>
                </div>
                <div className="truncate text-xs text-muted">{r.why}</div>
              </td>
              <td className="tabular hidden whitespace-nowrap py-2 pe-3 text-end text-xs text-faint @lg:table-cell">{r.sector}</td>
              <td className={cx('tabular whitespace-nowrap py-2 pe-3 text-end', flash(r))}>{price(r.price, r.currency)}</td>
              <td className={cx('tabular py-2 text-end', trendClass(r.change_percent))}>{pct(r.change_percent)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </ScrollBox>
  )
}
