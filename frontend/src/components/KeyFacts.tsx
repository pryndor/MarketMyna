import { useEffect, useState } from 'react'
import { getValuation, type Valuation } from '../api/compare'
import type { RiskFlags } from '../api/listings'
import type { StockOverview } from '../api/stocks'
import { cx } from '../lib/cx'
import { num, pct, trendClass } from '../lib/format'
import { loadOverview } from './StockOverview'
import { Icon } from './ui'

// The few numbers worth seeing before anything else, in one thin row under
// the stock bar: P/E against its sector, debt, returns on equity, earnings
// growth, price risk, distance from the 52-week high and the next results
// date. Facts only, no verdict: "above / below sector", like the Valuation
// card (marketmyna/core/compliance.py: no verdicts on a stock). It reuses
// the page's shared overview request; the valuation is one extra cached call.

export type FactView = 'value' | 'fundamentals' | 'technical' | 'events' | 'checks'

const ZONE = { below: 'below sector', in_line: 'in line with sector', above: 'above sector' } as const

const RISK_TONE: Record<string, string> = { low: 'text-up', medium: 'text-warn', high: 'text-down' }
const RISK_WORD: Record<string, string> = { low: 'Low', medium: 'Medium', high: 'High' }

type Fact = {
  key: string
  label: string
  value: string
  tone?: string
  note?: string
  title: string
  view: FactView
  /** The card that holds the full analysis of this number. */
  section: string
}

function item(o: StockOverview | null, label: string): number | null {
  for (const g of o?.fundamentals?.groups ?? []) {
    const hit = g.items.find((i) => i.label === label)
    if (hit) return hit.value
  }
  return null
}

function soon(date: string | null | undefined): string | null {
  if (!date) return null
  const at = new Date(date)
  const days = (at.getTime() - Date.now()) / 86_400_000
  if (!Number.isFinite(days) || days < -1 || days > 45) return null
  return at.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })
}

export default function KeyFacts({
  symbol,
  market,
  flags,
  ethical,
  onView,
}: {
  symbol: string
  market: string
  /** The listing's warning flags (thin trading, spike, penny...). */
  flags?: RiskFlags | null
  /** The Ethical screen tag (Ethical, Interest-based...), with its badge colours. */
  ethical?: { label: string; tone: string; reason?: string } | null
  /** Open the view and scroll to the card with the full analysis. */
  onView: (view: FactView, section: string) => void
}) {
  const key = `${symbol}:${market}`
  const [overview, setOverview] = useState<{ key: string; data: StockOverview } | null>(null)
  const [valuation, setValuation] = useState<{ key: string; data: Valuation } | null>(null)
  const business = market !== 'crypto' && !symbol.startsWith('^')

  useEffect(() => {
    let cancelled = false
    loadOverview(symbol, market)
      .then((data) => !cancelled && setOverview({ key, data }))
      .catch(() => {})
    if (business)
      getValuation(symbol, market)
        .then((data) => !cancelled && setValuation({ key, data }))
        .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [symbol, market, key, business])

  const o = overview?.key === key ? overview.data : null
  const v = valuation?.key === key && valuation.data.status === 'ok' ? valuation.data : null
  if (!o) return null

  const facts: Fact[] = []

  if (business && !o.fundamentals?.error) {
    const pe = item(o, 'P/E (trailing)') ?? item(o, 'P/E (forward)')
    const sectorPe = v?.multiples?.find((m) => m.key === 'pe' && !m.basis)?.sector_median ?? null
    if (pe != null && pe > 0)
      facts.push({
        key: 'pe',
        label: 'P/E',
        value: num(pe, 1),
        note: sectorPe != null ? `sector ${num(sectorPe, 1)}` : undefined,
        title: `Price / earnings ${num(pe, 1)}${sectorPe != null ? ` - sector median ${num(sectorPe, 1)}` : ''}. Open Valuation.`,
        view: 'value',
        section: 'section-valuation',
      })
    else if (pe != null && pe <= 0)
      facts.push({ key: 'pe', label: 'P/E', value: 'n/a', note: 'loss-making', tone: 'text-down', title: 'No P/E: the company made a loss over the last year. Open Valuation.', view: 'value', section: 'section-valuation' })

    if (v?.zone)
      facts.push({
        key: 'zone',
        label: 'Valuation',
        value: ZONE[v.zone],
        title: `P/E, P/B and P/S together against the ${v.sector ?? 'sector'} median. Open Valuation.`,
        view: 'value',
        section: 'section-valuation',
      })

    const de = item(o, 'Debt / equity')
    if (de != null)
      facts.push({
        key: 'de',
        label: 'Debt/equity',
        value: num(de, 2),
        tone: de > 2 ? 'text-down' : de > 1 ? 'text-warn' : undefined,
        title: `Debt is ${num(de, 2)}x the shareholders' equity. Open Fundamentals.`,
        view: 'fundamentals',
        section: 'section-fundamentals-financial-health',
      })

    const roe = item(o, 'Return on equity')
    if (roe != null)
      facts.push({ key: 'roe', label: 'ROE', value: `${num(roe, 1)}%`, title: 'Return on equity: yearly profit per 100 of shareholders\' money. Open Fundamentals.', view: 'fundamentals', section: 'section-fundamentals-profitability' })

    const growth = item(o, 'Earnings growth (YoY)')
    if (growth != null)
      facts.push({ key: 'eg', label: 'Earnings growth', value: pct(growth, 1), tone: trendClass(growth), title: 'Earnings change against the same quarter last year. Open Fundamentals.', view: 'fundamentals', section: 'section-fundamentals-growth' })
  }

  const r = o.risk && !o.risk.error ? o.risk : null
  if (r?.level)
    facts.push({
      key: 'risk',
      label: 'Price risk',
      value: RISK_WORD[r.level] ?? r.level,
      tone: RISK_TONE[r.level],
      note: `${num(r.volatility_pct, 0)}% swings, fell ${num(Math.abs(r.max_drawdown_pct), 0)}% at worst`,
      title: `Yearly volatility ${num(r.volatility_pct, 1)}%, largest fall from a peak ${num(r.max_drawdown_pct, 1)}%${r.beta != null ? `, beta ${num(r.beta, 2)}` : ''}. Open Technical & risk.`,
      view: 'technical',
      section: 'section-risk',
    })

  const t = o.technical && !o.technical.error ? o.technical : null
  if (t && Number.isFinite(t.from_high_pct))
    facts.push({
      key: 'high',
      label: '52w high',
      value: t.from_high_pct > -1 ? 'at high' : `${num(t.from_high_pct, 0)}%`,
      title: `52-week range ${num(t.low_52w)} - ${num(t.high_52w)}. Open Technical & risk.`,
      view: 'technical',
      section: 'section-technical',
    })

  const results = soon(o.events?.earnings_date)
  if (results) facts.push({ key: 'results', label: 'Results', value: results, title: 'Next results date. Open Analysts & earnings.', view: 'events', section: 'section-earnings' })

  const warnings = flags?.level && flags.level !== 'low' ? flags.flags : []

  if (!facts.length && !warnings.length && !ethical) return null

  return (
    // Stands apart from the small grey Recent row below: tinted band, bold
    // heading, larger bordered chips.
    <div
      className="no-scrollbar flex items-center gap-2 overflow-x-auto border-t border-line bg-accent-soft/40 px-4 py-2 @4xl:flex-wrap"
      aria-label="Key facts"
    >
      <span className="me-1 inline-flex shrink-0 items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-accent">
        <Icon name="radar" className="h-4 w-4" />
        Key facts
      </span>
      {ethical && (
        <button
          type="button"
          onClick={() => onView('checks', 'section-shariah')}
          title={`${ethical.reason ?? 'Ethical screen'}. Open Checklists & ethical.`}
          className={cx('inline-flex shrink-0 items-center rounded-md px-2.5 py-1 text-sm font-semibold hover:underline', ethical.tone)}
        >
          {ethical.label}
        </button>
      )}
      {warnings.length > 0 && (
        <button
          type="button"
          onClick={() => onView('technical', 'section-risk')}
          title={`Things to know: ${warnings.map((f) => f.label).join(' · ')}`}
          className={cx(
            'inline-flex shrink-0 items-center gap-1.5 rounded-md px-2.5 py-1 text-sm font-semibold',
            flags?.level === 'high' ? 'bg-down-soft text-down' : 'bg-warn-soft text-warn',
          )}
        >
          <Icon name="alert" className="h-4 w-4" />
          {warnings.length === 1 ? warnings[0].label : `${warnings.length} things to know`}
        </button>
      )}
      {facts.map((f) => (
        <button
          key={f.key}
          type="button"
          onClick={() => onView(f.view, f.section)}
          title={f.title}
          className="inline-flex shrink-0 items-baseline gap-1.5 rounded-md border border-line-strong bg-surface px-2.5 py-1 shadow-sm transition-colors hover:border-accent"
        >
          <span className="text-xs font-medium text-muted">{f.label}</span>
          <span className={cx('tabular text-sm font-bold', f.tone ?? 'text-fg')}>{f.value}</span>
          {f.note && <span className="text-xs text-muted">{f.note}</span>}
        </button>
      ))}
    </div>
  )
}
