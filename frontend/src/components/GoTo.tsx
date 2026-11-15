import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'
import { searchListings, type Listing } from '../api/listings'
import { cx } from '../lib/cx'
import { labelFor, MARKETS } from '../lib/options'
import { shows, useSection, type Section } from '../lib/section'
import { Icon, Spinner, type IconName } from './ui'

/** "Go to" box (Ctrl+K / Cmd+K): one
 * place to jump to any page, any Markets view or any stock, so moving
 * between sections never needs more than a few keys. */

export type GoToPage = { to: string; label: string; icon: IconName; note?: string }

// Markets views (MarketInsights TABS), kept here as plain ids so the menu
// does not load every view's code. `section` hides the other area's views.
type ViewId = 'hot_trade' | 'hot_invest' | 'watch' | 'pulse' | 'rotation' | 'funds' | 'deals' | 'screens' | 'custom' | 'mood' | 'flows' | 'world' | 'valuation' | 'commodities' | 'oil' | 'rates' | 'macro' | 'countries'
const VIEWS: { id: ViewId; icon: IconName; section?: Section }[] = [
  { id: 'hot_trade', icon: 'star', section: 'trader' },
  { id: 'hot_invest', icon: 'star', section: 'investor' },
  { id: 'watch', icon: 'eye' },
  { id: 'pulse', icon: 'analyze' },
  { id: 'rotation', icon: 'refresh', section: 'investor' },
  { id: 'funds', icon: 'portfolio', section: 'investor' },
  { id: 'deals', icon: 'portfolio', section: 'trader' },
  { id: 'screens', icon: 'filter', section: 'investor' },
  { id: 'custom', icon: 'pencil', section: 'investor' },
  { id: 'mood', icon: 'radar' },
  { id: 'flows', icon: 'compare' },
  { id: 'world', icon: 'globe' },
  { id: 'valuation', icon: 'sort', section: 'investor' },
  { id: 'commodities', icon: 'candles' },
  { id: 'oil', icon: 'compare', section: 'investor' },
  { id: 'rates', icon: 'grid', section: 'investor' },
  { id: 'macro', icon: 'globe', section: 'investor' },
  { id: 'countries', icon: 'globe', section: 'investor' },
]

type Row =
  | { kind: 'page'; key: string; label: string; icon: IconName; note?: string; to: string }
  | { kind: 'stock'; key: string; label: string; icon: IconName; note?: string; to: string; listing: Listing }

const norm = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N} ]/gu, '')

function matches(label: string, q: string) {
  const l = norm(label)
  return norm(q)
    .split(' ')
    .filter(Boolean)
    .every((w) => l.includes(w))
}

export default function GoTo({ pages }: { pages: GoToPage[] }) {
  const { t } = useTranslation('app')
  const { t: tm } = useTranslation('markets')
  const navigate = useNavigate()
  const section = useSection()
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState('')
  const [active, setActive] = useState(0)
  const [stocks, setStocks] = useState<Listing[]>([])
  const [loading, setLoading] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)

  // Ctrl+K / Cmd+K anywhere. Opening starts from an empty box.
  useEffect(() => {
    const show = () => {
      setQ('')
      setStocks([])
      setActive(0)
      setOpen(true)
    }
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        if (inputRef.current) setOpen(false)
        else show()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // Stocks: searched after a short pause, every market. Fewer than two
  // letters shows none (`term` below), so nothing to reset here.
  const term = q.trim()
  const searching = open && term.length >= 2
  useEffect(() => {
    if (!searching) return
    const ctrl = new AbortController()
    const id = window.setTimeout(() => {
      setLoading(true)
      searchListings(term, 'all', 'all', 6, ctrl.signal)
        .then((rows) => setStocks(rows))
        .catch(() => {})
        .finally(() => !ctrl.signal.aborted && setLoading(false))
    }, 180)
    return () => {
      window.clearTimeout(id)
      ctrl.abort()
    }
  }, [term, searching])

  const rows = useMemo<Row[]>(() => {
    const pageRows: Row[] = pages.map((p) => ({ kind: 'page', key: `p:${p.to}`, label: p.label, icon: p.icon, note: p.note, to: p.to }))
    const viewRows: Row[] = VIEWS.filter((v) => shows(section, v.section)).map((v) => ({
      kind: 'page',
      key: `v:${v.id}`,
      label: tm(`insights.tabs.${v.id}.label`),
      icon: v.icon,
      note: t('nav.markets.label'),
      to: `/?view=${v.id}`,
    }))
    const stockRows: Row[] = (searching ? stocks : []).map((s) => ({
      kind: 'stock',
      key: `s:${s.market}:${s.symbol}`,
      label: s.name || s.symbol,
      icon: 'analyze',
      note: `${s.symbol} · ${labelFor(MARKETS, s.market)}`,
      to: `/analyze?symbol=${encodeURIComponent(s.symbol)}&market=${encodeURIComponent(s.market)}`,
      listing: s,
    }))
    if (!term) return [...pageRows, ...viewRows]
    return [
      ...pageRows.filter((r) => matches(r.label, term)),
      ...viewRows.filter((r) => matches(r.label, term)),
      ...stockRows,
    ]
  }, [term, searching, pages, stocks, section, t, tm])

  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-idx="${active}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [active])

  if (!open) return null

  const go = (row: Row | undefined) => {
    if (!row) return
    setOpen(false)
    navigate(row.to)
  }

  const onKeyDown = (e: ReactKeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setActive((i) => Math.min(rows.length - 1, i + 1))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setActive((i) => Math.max(0, i - 1))
    } else if (e.key === 'Enter') {
      e.preventDefault()
      go(rows[active])
    } else if (e.key === 'Escape') {
      e.preventDefault()
      setOpen(false)
    }
  }

  // Group headings in the order rows appear.
  const heading = (r: Row) => (r.kind === 'stock' ? t('go.stocks') : r.key.startsWith('v:') ? t('go.views') : t('go.pages'))

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center px-4 pt-[12vh]" role="dialog" aria-modal="true" aria-label={t('go.title')}>
      <div className="absolute inset-0 bg-black/55" onClick={() => setOpen(false)} />
      <div className="relative w-full max-w-xl overflow-hidden rounded-lg border border-line-strong bg-surface shadow-2xl">
        <div className="flex items-center gap-2.5 border-b border-line px-4">
          <Icon name="search" className="h-4 w-4 text-faint" />
          <input
            ref={inputRef}
            autoFocus
            value={q}
            onChange={(e) => {
              setQ(e.target.value)
              setActive(0)
            }}
            onKeyDown={onKeyDown}
            placeholder={t('go.placeholder')}
            aria-label={t('go.placeholder')}
            role="combobox"
            aria-expanded
            aria-controls="goto-list"
            aria-activedescendant={rows[active] ? `goto-${active}` : undefined}
            className="h-12 min-w-0 flex-1 bg-transparent text-sm text-fg placeholder:text-faint focus:outline-none"
          />
          {loading && searching && <Spinner className="h-4 w-4 text-faint" />}
          <kbd className="rounded border border-line px-1.5 py-0.5 text-[10px] text-faint">Esc</kbd>
        </div>
        <div ref={listRef} id="goto-list" role="listbox" className="max-h-[55vh] overflow-y-auto py-1">
          {rows.length === 0 && !(loading && searching) && <p className="px-4 py-6 text-center text-sm text-faint">{t('go.none')}</p>}
          {rows.map((r, i) => (
            <div key={r.key}>
              {(i === 0 || heading(rows[i - 1]) !== heading(r)) && (
                <div className="px-4 pt-2.5 pb-1 text-[10px] font-semibold tracking-wide text-faint uppercase">{heading(r)}</div>
              )}
              <button
                type="button"
                id={`goto-${i}`}
                data-idx={i}
                role="option"
                aria-selected={i === active}
                onMouseMove={() => setActive(i)}
                onClick={() => go(r)}
                className={cx(
                  'flex w-full items-center gap-3 px-4 py-2 text-start text-sm',
                  i === active ? 'bg-accent-soft text-fg' : 'text-muted',
                )}
              >
                <Icon name={r.icon} className="h-4 w-4 shrink-0 text-faint" />
                <span className="min-w-0 flex-1 truncate">{r.label}</span>
                {r.kind === 'stock' && r.listing.price != null && (
                  <span className="tabular shrink-0 text-xs text-muted">{r.listing.price.toLocaleString()}</span>
                )}
                {r.note && <span className="max-w-[45%] shrink-0 truncate text-xs text-faint">{r.note}</span>}
              </button>
            </div>
          ))}
        </div>
        <div className="border-t border-line px-4 py-2 text-[11px] text-faint">{t('go.hint')}</div>
      </div>
    </div>
  )
}
