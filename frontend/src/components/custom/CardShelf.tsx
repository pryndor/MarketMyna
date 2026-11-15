import { useEffect, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { listPortfolios } from '../../api/portfolio'
import { listWatchlists, type WatchlistSummary } from '../../api/watchlists'
import { cx } from '../../lib/cx'
import { DEFAULT_FIELDS, PINS, newCardId, type CustomCardSpec, type PinId } from '../../lib/customCards'
import { Icon } from '../ui'
import type { CardPreset } from './CardBuilder'

/** One card type on the shelf. `make` gives a finished card (lands with data
 * at once); `preset` lands with its settings open, for a choice still to make
 * (which stocks, which stock). */
export type CardTemplate = {
  key: string
  label: string
  thumb: Thumb
  make?: () => CustomCardSpec
  preset?: CardPreset
  /** Why it can't be used yet (no portfolio, no watchlist). */
  off?: string
}

type Thumb = 'list' | 'tiles' | 'line' | 'bars' | 'table'

const LINE_PINS: PinId[] = ['chart', 'technical', 'activity', 'mood', 'news']
const TABLE_PINS: PinId[] = ['statements', 'peers', 'estimates', 'dividends', 'earnings']
const thumbFor = (p: PinId): Thumb => (LINE_PINS.includes(p) ? 'line' : TABLE_PINS.includes(p) ? 'table' : 'bars')

/** A small picture of what the card looks like. */
function Picture({ kind }: { kind: Thumb }) {
  const bar = 'block h-1.5 rounded-full bg-line-strong'
  return (
    <span aria-hidden className="flex h-11 flex-col justify-center gap-1 rounded-md bg-raised px-2">
      {kind === 'list' && [100, 100, 100].map((w, i) => <span key={i} className={bar} style={{ width: `${w}%` }} />)}
      {kind === 'table' && [100, 70, 100, 55].map((w, i) => <span key={i} className={cx(bar, 'h-1')} style={{ width: `${w}%` }} />)}
      {kind === 'bars' && [80, 50, 95].map((w, i) => <span key={i} className={cx(bar, i === 1 && 'bg-accent/60')} style={{ width: `${w}%` }} />)}
      {kind === 'tiles' && (
        <span className="grid grid-cols-3 gap-1">
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <span key={i} className="h-3 rounded-sm bg-line-strong" />
          ))}
        </span>
      )}
      {kind === 'line' && (
        <svg viewBox="0 0 60 24" className="h-7 w-full">
          <path d="M0 20 L12 15 L22 17 L34 8 L46 11 L60 3" fill="none" stroke="var(--color-accent)" strokeWidth="2" strokeLinejoin="round" />
        </svg>
      )}
    </span>
  )
}

/** The shelf "+ Add card" opens above a board: every card type as a small
 * picture. Drag one onto the board where it should go, or click it to put it
 * at the end. Part of the page, not a pop-up. */
export default function CardShelf({
  onPick,
  onPress,
  onClose,
}: {
  onPick: (tpl: CardTemplate) => void
  /** A press that may become a drag (the board follows the pointer). */
  onPress: (tpl: CardTemplate, e: ReactPointerEvent) => void
  onClose: () => void
}) {
  const { t } = useTranslation('app')
  const [portfolios, setPortfolios] = useState<string[] | null>(null)
  const [watchlists, setWatchlists] = useState<WatchlistSummary[] | null>(null)

  useEffect(() => {
    listPortfolios().then(setPortfolios, () => setPortfolios([]))
    listWatchlists().then(setWatchlists, () => setWatchlists([]))
  }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])

  const pf = portfolios?.[0]
  const wl = watchlists?.[0]
  const name = (src: 'portfolio' | 'watchlist' | 'pick', kind: 'list' | 'tiles') => `${t(`cards.source.${src}`)} · ${t(`cards.kind.${kind}`)}`
  const mine: CardTemplate[] = (['list', 'tiles'] as const).flatMap((kind) => [
    {
      key: `portfolio-${kind}`,
      label: name('portfolio', kind),
      thumb: kind,
      off: portfolios == null ? '…' : pf ? undefined : t('cards.noPortfolios'),
      make: pf
        ? () => ({ id: newCardId(), kind, title: pf, source: { kind: 'portfolio' as const, name: pf }, fields: DEFAULT_FIELDS.portfolio })
        : undefined,
    },
    {
      key: `watchlist-${kind}`,
      label: name('watchlist', kind),
      thumb: kind,
      off: watchlists == null ? '…' : wl ? undefined : t('cards.noWatchlists'),
      make: wl
        ? () => ({ id: newCardId(), kind, title: wl.name, source: { kind: 'watchlist' as const, id: wl.id, name: wl.name }, fields: DEFAULT_FIELDS.other })
        : undefined,
    },
    { key: `pick-${kind}`, label: name('pick', kind), thumb: kind, preset: { kind, sourceKind: 'pick' as const } },
  ])
  const one: CardTemplate[] = PINS.map((p) => ({
    key: `pin-${p}`,
    label: t(`cards.pin.${p}`),
    thumb: thumbFor(p),
    preset: { kind: 'stock', pin: p },
  }))

  const tile = (tpl: CardTemplate) => (
    <button
      key={tpl.key}
      type="button"
      disabled={!!tpl.off}
      title={tpl.off && tpl.off !== '…' ? tpl.off : undefined}
      onPointerDown={(e) => !tpl.off && onPress(tpl, e)}
      onClick={() => onPick(tpl)}
      className="group/tile relative w-32 shrink-0 cursor-grab touch-none select-none rounded-lg border border-line bg-canvas p-1.5 text-start transition-colors hover:border-accent active:cursor-grabbing disabled:cursor-not-allowed disabled:opacity-40"
    >
      <Icon name="grip" className="absolute end-2.5 top-2.5 h-3.5 w-3.5 text-faint transition-colors group-hover/tile:text-accent-fg" />
      <Picture kind={tpl.thumb} />
      <span className="mt-1.5 block truncate px-0.5 text-[12px] font-medium">{tpl.label}</span>
    </button>
  )

  return (
    <section aria-label={t('cards.addTitle')} className="mb-4 rounded-lg border border-line bg-surface">
      <div className="flex items-center gap-3 border-b border-line px-4 py-2">
        <Icon name="plus" className="h-4 w-4 text-accent-fg" />
        <h2 className="text-sm font-semibold">{t('cards.addTitle')}</h2>
        <p className="min-w-0 flex-1 truncate text-xs text-faint">{t('cards.shelfHint')}</p>
        <button type="button" onClick={onClose} aria-label={t('cards.cancel')} className="grid h-7 w-7 place-items-center rounded-md text-faint hover:bg-raised hover:text-fg">
          <Icon name="x" className="h-4 w-4" />
        </button>
      </div>
      <div className="flex gap-4 overflow-x-auto px-4 py-3">
        <div className="shrink-0">
          <div className="mb-1.5 text-[10px] font-semibold tracking-wide text-faint uppercase">{t('cards.myStocks')}</div>
          <div className="flex gap-2">{mine.map(tile)}</div>
        </div>
        <div className="shrink-0 border-s border-line ps-4">
          <div className="mb-1.5 text-[10px] font-semibold tracking-wide text-faint uppercase">{t('cards.kind.stock')}</div>
          <div className="flex gap-2">{one.map(tile)}</div>
        </div>
      </div>
    </section>
  )
}
