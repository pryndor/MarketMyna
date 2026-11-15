/** The rows a custom stock card shows: its source's stocks (a portfolio's
 * holdings, a watchlist's items or picked stocks) joined with their listing
 * (price, day move, 52-week range, size, sector) and, for a portfolio, the
 * position (shares, value, gain, weight). Reloads every minute; live prices
 * tick on top through useLiveQuotes. */

import { useEffect, useMemo, useState } from 'react'
import { getPortfolio } from '../api/portfolio'
import { getWatchlist } from '../api/watchlists'
import { lookupListings } from '../api/listings'
import type { CardSource } from './customCards'
import { errorMessage } from './format'
import { useLiveQuotes } from './liveQuotes'

export type StockRow = {
  key: string
  symbol: string
  market: string
  name: string
  currency: string | null
  price: number | null
  change: number | null
  change_percent: number | null
  volume: number | null
  market_cap: number | null
  high_52w: number | null
  low_52w: number | null
  sector: string | null
  shares?: number
  value?: number
  gain?: number
  gain_percent?: number
  weight?: number
}

const REFRESH_MS = 60_000

const base = (market: string, symbol: string) =>
  market === 'india' ? symbol.toUpperCase().replace(/\.(NS|BO)$/, '') : symbol.toUpperCase()

type Raw = { symbol: string; market: string; name?: string; shares?: number; value?: number; gain?: number; gain_percent?: number; price?: number }

async function sourceStocks(source: CardSource): Promise<Raw[]> {
  if (source.kind === 'pick') return source.items
  if (source.kind === 'watchlist') {
    const w = await getWatchlist(source.id)
    return w.items.map((i) => ({ symbol: i.symbol, market: i.market, name: i.name }))
  }
  const p = await getPortfolio(source.name)
  return Object.values(p.holdings)
    .filter((h) => h.quantity > 0)
    .map((h) => ({
      symbol: h.symbol,
      market: h.market,
      name: h.name,
      shares: h.quantity,
      value: h.market_value ?? h.quantity * h.current_price,
      gain: h.unrealized_gain,
      gain_percent: h.unrealized_gain_percent,
      price: h.current_price,
    }))
}

export function useStockRows(source: CardSource | undefined) {
  const [raw, setRaw] = useState<{ rows: StockRow[]; at: number } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const sourceKey = JSON.stringify(source ?? null)

  useEffect(() => {
    if (!source) return
    let cancelled = false
    const load = async () => {
      try {
        const stocks = await sourceStocks(source)
        const listed = stocks.filter((s) => s.market !== 'mf')
        const found = await lookupListings(listed.map((s) => ({ symbol: s.symbol, market: s.market })))
        const total = stocks.reduce((sum, s) => sum + (s.value ?? 0), 0)
        const rows: StockRow[] = stocks.map((s) => {
          const l = found[`${s.market}:${s.symbol}`]
          return {
            key: `${s.market}:${s.symbol}`,
            symbol: l?.symbol ?? base(s.market, s.symbol),
            market: s.market,
            name: l?.name ?? s.name ?? s.symbol,
            currency: l?.currency ?? null,
            price: l?.price ?? s.price ?? null,
            change: l?.change ?? null,
            change_percent: l?.change_percent ?? null,
            volume: l?.volume ?? null,
            market_cap: l?.market_cap ?? null,
            high_52w: l?.high_52w ?? null,
            low_52w: l?.low_52w ?? null,
            sector: l?.sector ?? null,
            shares: s.shares,
            value: s.value,
            gain: s.gain,
            gain_percent: s.gain_percent,
            weight: s.value != null && total > 0 ? (s.value / total) * 100 : undefined,
          }
        })
        if (!cancelled) {
          setRaw({ rows, at: Date.now() })
          setError(null)
        }
      } catch (err) {
        if (!cancelled) setError(errorMessage(err))
      }
    }
    void load()
    const id = window.setInterval(load, REFRESH_MS)
    return () => {
      cancelled = true
      window.clearInterval(id)
    }
    // sourceKey stands for `source` (a new object each render).
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [sourceKey])

  // Live prices on top (the same cheap shared feed as Markets); a
  // position's value follows the live price.
  const liveRows = useMemo(() => (raw?.rows ?? []).filter((r) => r.market !== 'mf'), [raw])
  const live = useLiveQuotes(liveRows)
  const ticked = new Map(live.rows.map((r) => [r.key, r]))
  const rows = (raw?.rows ?? []).map((r) => {
    const t = ticked.get(r.key)
    if (!t || t.price == null || t.price === r.price) return r
    return { ...t, value: r.shares != null ? r.shares * t.price : r.value }
  })
  return { rows, loaded: raw != null, error }
}
