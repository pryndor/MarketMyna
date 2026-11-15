/** Cards the user makes themselves ("+ Add card" on any board): a list or
 * tiles of stocks from a portfolio, a watchlist or picked stocks with the
 * details they choose, or any Analyze card pinned to one stock. Saved per
 * user and per board in this browser, like the card layout (CardBoard). */

import { createContext, useContext } from 'react'
import { create } from 'zustand'
import { getJSON, setJSON } from './storage'

export type StockRef = { symbol: string; market: string; name?: string }

export type CardSource =
  | { kind: 'portfolio'; name: string }
  | { kind: 'watchlist'; id: number; name: string }
  | { kind: 'pick'; items: StockRef[] }

/** What a list column / tile line can show. Portfolio-only ones need shares. */
export const FIELDS = [
  'price',
  'change_percent',
  'change',
  'shares',
  'value',
  'gain_percent',
  'gain',
  'weight',
  'range52',
  'high_52w',
  'low_52w',
  'market_cap',
  'sector',
  'volume',
] as const
export type FieldId = (typeof FIELDS)[number]
export const PORTFOLIO_FIELDS: FieldId[] = ['shares', 'value', 'gain_percent', 'gain', 'weight']
export const DEFAULT_FIELDS: Record<'portfolio' | 'other', FieldId[]> = {
  portfolio: ['price', 'change_percent', 'value', 'gain_percent', 'weight'],
  other: ['price', 'change_percent', 'range52', 'market_cap', 'sector'],
}

/** Analyze cards that can be pinned to one stock. */
export const PINS = [
  'chart',
  'activity',
  'sector',
  'technical',
  'risk',
  'news',
  'fundamentals',
  'meter',
  'dcf',
  'peers',
  'estimates',
  'dividends',
  'earnings',
  'statements',
  'ethical',
  'mood',
] as const
export type PinId = (typeof PINS)[number]

export type CustomCardSpec = {
  id: string
  kind: 'list' | 'tiles' | 'stock'
  title: string
  source?: CardSource
  fields?: FieldId[]
  stock?: StockRef
  pin?: PinId
}

const KEY = 'marketmyna.cards'

type Saved = Record<string, CustomCardSpec[]>

function read(user: string): Saved {
  const v = getJSON<Saved>(`${KEY}.${user}`)
  return v && typeof v === 'object' ? v : {}
}

const write = (user: string, saved: Saved) => setJSON(`${KEY}.${user}`, saved)

type Store = {
  byUser: Record<string, Saved>
  load: (user: string) => Saved
  save: (user: string, board: string, card: CustomCardSpec) => void
  remove: (user: string, board: string, id: string) => void
}

export const useCustomCards = create<Store>((set, get) => ({
  byUser: {},
  load: (user) => {
    const have = get().byUser[user]
    if (have) return have
    const saved = read(user)
    set((s) => ({ byUser: { ...s.byUser, [user]: saved } }))
    return saved
  },
  save: (user, board, card) => {
    const saved = { ...get().load(user) }
    const list = saved[board] ?? []
    saved[board] = list.some((c) => c.id === card.id) ? list.map((c) => (c.id === card.id ? card : c)) : [...list, card]
    write(user, saved)
    set((s) => ({ byUser: { ...s.byUser, [user]: saved } }))
  },
  remove: (user, board, id) => {
    const saved = { ...get().load(user) }
    saved[board] = (saved[board] ?? []).filter((c) => c.id !== id)
    write(user, saved)
    set((s) => ({ byUser: { ...s.byUser, [user]: saved } }))
  },
}))

export function newCardId(): string {
  return `c${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
}

/** How a stock in a custom card opens. Analyze switches to it in place
 * (same tab); elsewhere it opens Analyze. */
export const StockOpener = createContext<((stock: StockRef) => void) | null>(null)
export function useStockOpener() {
  return useContext(StockOpener)
}

/** A small tag the card header shows after the title (the pinned stock). */
export const CardTag = createContext<string | null>(null)
