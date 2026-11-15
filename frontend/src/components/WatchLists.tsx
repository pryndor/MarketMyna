import { Fragment, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { analyzeLink, getWatchLists, getWatchNotes, type PicksRecord, type WatchBoard, type WatchNotes, type WatchPeriod } from '../api/listings'
import { cx } from '../lib/cx'
import { errorMessage, num, pct, price, relativeTime, trendClass } from '../lib/format'
import { InsightActive, liveEvery, useInsight } from '../lib/insight'
import { useLiveLists } from '../lib/liveQuotes'
import { getAiStatus } from '../api/agent'
import CardBoard, { type BoardItem } from './CardBoard'
import InsightLive from './InsightLive'
import InsightLoader from './InsightLoader'
import { Badge, Button, Card, CardHeader, ScrollBox, Segmented } from './ui'
import { getText, setText } from '../lib/storage'

// "Stocks to watch" (today / this week / this month) and "New stock ideas"
// on the Markets page; server side marketmyna/services/stocks_to_watch.py. The AI
// notes need an AI model (a key in Settings, or LLM_MODEL for a local one).

// The switch on Stocks to watch: Today / This week / This month. New ideas has its own
// Markets menu item (fixedPeriod="ideas"); an old saved 'ideas' pick falls back to Today here.
const PERIOD_KEY = 'marketmyna.watch.period'

const PERIODS = [
  { value: 'day', label: 'Today', hint: 'Moves and breakouts in today’s session' },
  { value: 'week', label: 'This week', hint: 'The last 5 sessions against the usual' },
  { value: 'month', label: 'This month', hint: 'The last 21 sessions: trends turning and extremes' },
  {
    value: 'ideas',
    label: 'New ideas',
    hint: 'Stocks turning up from a weak spot: the top 5 across the market and up to 3 per sector, then 5-stock lists of sound businesses whose trend just turned; New = not on the list a week ago',
  },
]
const SWITCH = PERIODS.filter((p) => p.value !== 'ideas')
const PERIOD_VALUES = PERIODS.map((p) => p.value)

const LOADING: Record<WatchPeriod, string[]> = {
  day: ['Loading a year of prices for the largest stocks…', 'Comparing today’s volume with the usual…', 'Finding breakouts…'],
  week: ['Loading a year of prices for the largest stocks…', 'Measuring this week against the last 4…', 'Spotting volume building…'],
  month: ['Loading a year of prices for the largest stocks…', 'Checking 50- and 200-day averages…', 'Reading RSI…'],
  ideas: ['Reading fundamentals for the largest stocks…', 'Scoring turning points…', 'Picking the clearest per sector…'],
}

/** "Stocks to watch": Today / This week / This month / New ideas, one step at
 * a time, from short-term moves to longer-term ideas. */
export default function WatchLists({ market, fixedPeriod, ideasOnly }: { market: string; fixedPeriod?: string; /** The New stock ideas view: no period switch. */ ideasOnly?: boolean }) {
  const [periodPick, setPeriodPick] = useState(() => fixedPeriod ?? getText(PERIOD_KEY) ?? 'day')
  const allowed = fixedPeriod ? PERIOD_VALUES : SWITCH.map((p) => p.value)
  const period = (allowed.includes(periodPick) ? periodPick : 'day') as WatchPeriod
  const ideas = period === 'ideas'
  const { data, error, at } = useInsight((signal) => getWatchLists(market, period, signal), [market, period], liveEvery(60_000))

  // One poll for the live prices of every card.
  const onScreen = useContext(InsightActive)
  const lists = useMemo(() => data?.boards.map((b) => b.rows) ?? [], [data])
  const ticking = useLiveLists(lists, onScreen)

  // While the next step loads, keep the space the cards took, so the page
  // doesn't shrink and jump the scroll (and the switch with it).
  const boxRef = useRef<HTMLDivElement>(null)
  const [hold, setHold] = useState<number | undefined>(undefined)

  function pickPeriod(p: string) {
    if (p === period) return
    setHold(boxRef.current?.offsetHeight)
    setText(PERIOD_KEY, p)
    setPeriodPick(p)
  }

  // Each list (Breakouts, Volume building, ...) is its own card.
  const items: BoardItem[] = (data?.boards ?? []).map((b) => ({
    id: b.key,
    title: b.title,
    node: (
      <Card className="overflow-hidden">
        <CardHeader
          title={b.title}
          description={b.description}
          actions={
            <span
              className={cx('tabular rounded px-1.5 py-0.5 text-[11px] font-medium', b.rows.length ? (ideas ? 'bg-up-soft text-up' : 'bg-accent-soft text-accent-fg') : 'text-faint')}
              title={`${b.rows.length} stocks`}
            >
              {b.rows.length}
            </span>
          }
        />
        <div className="px-4 py-3">
          <Board key={`${market}.${period}.${b.key}`} market={market} period={period} board={b} rows={b.rows.map(ticking.live)} flash={ticking.flash} />
        </div>
      </Card>
    ),
  }))

  if (data?.picks_record && (data.picks_record.days.length > 0 || data.picks_record.text)) {
    items.splice(1, 0, { id: 'picks_record', wide: true, title: 'Top stocks: record', node: <PicksRecordCard record={data.picks_record} /> })
  }


  return (
    <div>
      {/* The switch sits alone at the right, fixed: its hint goes on the left
          so a longer or shorter hint can't push it around. */}
      <div className="mb-3 flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1">
          <h2 className="text-base font-semibold">{ideasOnly ? 'New stock ideas' : 'Stocks to watch'}</h2>
          <p className="text-xs text-muted">
            {ideasOnly ? '3 to 5 top stocks by score every session, turning points by sector, and quality stocks whose trend just turned' : 'What stands out among the largest stocks today, this week and this month (new ideas have their own menu item)'}
            {data && ` · ${data.universe} · facts, not advice`}
          </p>
          <p className="text-xs text-faint">{PERIODS.find((p) => p.value === period)?.hint}</p>
          <div className="min-h-5">{data && <InsightLive live={data.live} at={at} ticking={ticking.status.updated} />}</div>
        </div>
        {!ideasOnly && (
          <div className="ms-auto shrink-0">
            <Segmented size="sm" options={SWITCH} value={period} onChange={pickPeriod} />
          </div>
        )}
      </div>
      <div ref={boxRef} style={{ minHeight: data ? undefined : hold }}>
        {error && <Card><p className="px-4 py-4 text-sm text-down">{error}</p></Card>}
        {!data && !error && <Card><InsightLoader className="min-h-56" steps={LOADING[period]} /></Card>}
        {data?.market_turn && data.market_turn.phase !== 'unknown' && (
          <div
            className={cx(
              'mb-3 rounded-lg border px-3 py-2 text-sm',
              data.market_turn.phase === 'turning_up' || data.market_turn.phase === 'uptrend'
                ? 'border-up/30 bg-up-soft'
                : data.market_turn.phase === 'turning_down' || data.market_turn.phase === 'downtrend'
                  ? 'border-down/30 bg-down-soft'
                  : 'border-line bg-raised',
            )}
          >
            <span className="font-semibold">Where the market stands: </span>
            {data.market_turn.text}
          </div>
        )}
        {data && <CardBoard board={`markets.watch.${period}`} items={items} />}
      </div>
    </div>
  )
}

function Board({
  market,
  period,
  board,
  rows,
  flash,
}: {
  market: string
  period: WatchPeriod
  board: WatchBoard
  rows: WatchBoard['rows']
  flash: (r: WatchBoard['rows'][number]) => string
}) {
  // null while checking; the notes button stays off without an AI model.
  const [aiReady, setAiReady] = useState<boolean | null>(null)
  useEffect(() => {
    let cancelled = false
    getAiStatus()
      .then((s) => !cancelled && setAiReady(s.configured))
      .catch(() => !cancelled && setAiReady(null))
    return () => {
      cancelled = true
    }
  }, [])
  const [notes, setNotes] = useState<WatchNotes | null>(null)
  const [busy, setBusy] = useState(false)
  const [noteError, setNoteError] = useState<string | null>(null)

  async function loadNotes() {
    setBusy(true)
    setNoteError(null)
    try {
      setNotes(await getWatchNotes(market, period, board.key))
    } catch (err) {
      setNoteError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  if (rows.length === 0) return <p className="py-6 text-center text-sm text-muted">Nothing on this list right now.</p>

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="secondary" size="sm" icon="chat" onClick={loadNotes} disabled={busy || aiReady === false}>
          {busy ? 'Writing notes…' : notes ? 'Refresh AI notes' : 'AI notes on this list'}
        </Button>
        {aiReady === false && (
          <span className="text-[12px] text-faint">
            Needs an AI model:{' '}
            <Link to="/settings" className="font-medium text-accent hover:underline">
              add a key in Settings
            </Link>
          </span>
        )}
      </div>
      {noteError && <p className="text-sm text-down">{noteError}</p>}
      {notes?.summary && (
        <div className="rounded-lg border border-accent/30 bg-accent-soft/40 px-3 py-2 text-sm">
          <div className="mb-0.5 text-[11px] font-medium text-muted">AI read of this list · {relativeTime(notes.at)}</div>
          {notes.summary}
        </div>
      )}
      <ScrollBox className="pe-1" maxHeight="36rem">
        <table className="w-full text-sm">
          <tbody className="divide-y divide-line">
            {rows.map((r, i) => (
              <Fragment key={r.symbol}>
              {board.group === 'sector' && r.sector !== rows[i - 1]?.sector && (
                <tr>
                  <td colSpan={4} className="pt-3 pb-1 text-[11px] font-semibold tracking-wide text-faint uppercase">{r.sector ?? 'Other'}</td>
                </tr>
              )}
              <tr className="align-top">
                <td className="w-full max-w-0 py-2 pe-3">
                  <div className="flex items-baseline gap-2">
                    <Link to={analyzeLink(r)} className="font-mono text-sm hover:text-accent-fg">
                      {r.symbol}
                    </Link>
                    <span className="truncate text-[12px] text-faint">{r.name}</span>
                    {r.score != null && (
                      <span className="tabular shrink-0 text-[11px] text-faint" title="How clearly it is turning up: points for each sign in the line below">
                        turn score {r.score}
                      </span>
                    )}
                    {r.new && (
                      <span className="shrink-0" title={r.since ? `First on the lists ${r.since}` : undefined}>
                        <Badge tone="up">New</Badge>
                      </span>
                    )}
                  </div>
                  {(r.weak || r.pick_change != null) && (
                    <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px]">
                      {r.weak && <span title={r.kind === 'trend' ? 'Few clear turns today: a steady uptrend fills the list' : 'Few clear turns today: a weaker turn fills the list'}><Badge tone="warn">Weaker signal</Badge></span>}
                      {r.pick_change != null && (
                        <span className="tabular text-faint" title={`Measured from ${num(r.pick_base ?? null, 2)}, the close before this session`}>
                          since the list: <span className={trendClass(r.pick_change)}>{pct(r.pick_change)}</span>
                        </span>
                      )}
                    </div>
                  )}
                  <div className="text-xs text-muted">{r.why}</div>
                  {r.watch_low != null && r.watch_high != null && (
                    <div className="tabular text-[11px] text-faint" title="Lowest and highest close of the 20 sessions before today">
                      Watch: 20-day low {num(r.watch_low, 2)} · high {num(r.watch_high, 2)}
                      {r.rsi != null && ` · RSI ${num(r.rsi, 0)}`}
                    </div>
                  )}
                  {notes?.stocks[r.symbol] && <div className="mt-1 text-xs text-fg">{notes.stocks[r.symbol]}</div>}
                </td>
                <td className="tabular hidden whitespace-nowrap py-2 pe-3 text-end text-xs text-faint @lg:table-cell">{r.sector}</td>
                <td className={cx('tabular whitespace-nowrap py-2 pe-3 text-end', flash(r))}>{price(r.price, r.currency)}</td>
                <td className={cx('tabular py-2 text-end', trendClass(r.change_percent))}>{pct(r.change_percent)}</td>
              </tr>
              </Fragment>
            ))}
          </tbody>
        </table>
      </ScrollBox>
    </div>
  )
}

const WINDOW_LABEL: Record<'d1' | 'w1' | 'm1', string> = { d1: 'After 1 day', w1: 'After 1 week', m1: 'After 1 month' }

/** How the earlier "Top stocks by score" lists did, against the average large stock. */
function PicksRecordCard({ record }: { record: PicksRecord }) {
  const windows = (['d1', 'w1', 'm1'] as const).filter((k) => record.summary[k])
  return (
    <Card className="overflow-hidden">
      <CardHeader title="Top stocks: record" description="each session’s list, checked afterwards" />
      <div className="space-y-3 px-4 py-3">
        <p className="text-sm">{record.text}</p>
        {windows.length > 0 && (
          <div className="grid gap-2 @md:grid-cols-3">
            {windows.map((k) => {
              const w = record.summary[k]!
              return (
                <div key={k} className="rounded-lg border border-line px-3 py-2">
                  <div className="text-xs text-muted">{WINDOW_LABEL[k]}</div>
                  <div className={cx('tabular text-lg font-semibold', trendClass(w.avg))}>{pct(w.avg)}</div>
                  <div className="text-xs text-faint">
                    average large stock {pct(w.market)} · ahead on {w.beat_days} of {w.days} days
                  </div>
                </div>
              )
            })}
          </div>
        )}
        {record.days.length > 0 && (
          <ScrollBox className="pe-1" maxHeight="20rem">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-[11px] text-faint">
                  <th className="py-1 pe-3 text-start font-medium">Session</th>
                  <th className="py-1 pe-3 text-start font-medium">Stocks (move since the list)</th>
                  <th className="py-1 text-end font-medium">Average so far</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {record.days.map((d) => (
                  <tr key={d.date} className="align-top">
                    <td className="tabular py-1.5 pe-3 whitespace-nowrap">{d.date}</td>
                    <td className="py-1.5 pe-3 text-xs">
                      {d.picks.map((p, i) => (
                        <span key={p.symbol} className="whitespace-nowrap">
                          {i > 0 && ' · '}
                          <span className="font-mono">{p.symbol}</span>{' '}
                          <span className={cx('tabular', trendClass(p.change))}>{p.change != null ? pct(p.change) : '—'}</span>
                        </span>
                      ))}
                    </td>
                    <td className={cx('tabular py-1.5 text-end', trendClass(d.so_far))}>{d.so_far != null ? pct(d.so_far) : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </ScrollBox>
        )}
        <p className="text-xs text-faint">{record.note}</p>
      </div>
    </Card>
  )
}
