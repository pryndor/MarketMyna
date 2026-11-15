import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { listPortfolios } from '../../api/portfolio'
import { listWatchlists, type WatchlistSummary } from '../../api/watchlists'
import {
  DEFAULT_FIELDS,
  FIELDS,
  PINS,
  PORTFOLIO_FIELDS,
  newCardId,
  type CardSource,
  type CustomCardSpec,
  type FieldId,
  type PinId,
  type StockRef,
} from '../../lib/customCards'
import { cx } from '../../lib/cx'
import { labelFor, MARKETS } from '../../lib/options'
import SymbolSearch from '../SymbolSearch'
import { Button, Field, Icon, Input, Segmented, Select } from '../ui'

type Kind = CustomCardSpec['kind']
type SourceKind = CardSource['kind']

/** Choices a new card starts from (a card type dropped from the shelf). */
export type CardPreset = { kind: Kind; sourceKind?: SourceKind; pin?: PinId }

/** The settings of a card, shown inside the card's own place on the board
 * (no pop-up): a card dropped from the shelf that still needs a choice, or
 * "Edit card". What the card shows, which stocks, which details, its name. */
export default function CardBuilder({
  initial,
  preset,
  onSave,
  onRemove,
  onClose,
}: {
  initial?: CustomCardSpec
  preset?: CardPreset
  onSave: (card: CustomCardSpec) => void
  onRemove?: () => void
  onClose: () => void
}) {
  const { t } = useTranslation('app')
  const [kind, setKind] = useState<Kind>(initial?.kind ?? preset?.kind ?? 'list')
  const [sourceKind, setSourceKind] = useState<SourceKind>(initial?.source?.kind ?? preset?.sourceKind ?? 'portfolio')
  const [portfolios, setPortfolios] = useState<string[] | null>(null)
  const [watchlists, setWatchlists] = useState<WatchlistSummary[] | null>(null)
  const [portfolio, setPortfolio] = useState(initial?.source?.kind === 'portfolio' ? initial.source.name : '')
  const [watchlist, setWatchlist] = useState<number | null>(initial?.source?.kind === 'watchlist' ? initial.source.id : null)
  const [picked, setPicked] = useState<StockRef[]>(initial?.source?.kind === 'pick' ? initial.source.items : [])
  const [fields, setFields] = useState<FieldId[]>(
    initial?.fields ?? DEFAULT_FIELDS[(initial?.source?.kind ?? preset?.sourceKind ?? 'portfolio') === 'portfolio' ? 'portfolio' : 'other'],
  )
  const [stock, setStock] = useState<StockRef | null>(initial?.stock ?? null)
  const [pin, setPin] = useState<PinId>(initial?.pin ?? preset?.pin ?? 'chart')
  const [search, setSearch] = useState('')
  const [title, setTitle] = useState(initial?.title ?? '')
  const [titleTouched, setTitleTouched] = useState(!!initial)

  useEffect(() => {
    listPortfolios()
      .then((names) => {
        setPortfolios(names)
        setPortfolio((p) => p || names[0] || '')
      })
      .catch(() => setPortfolios([]))
    listWatchlists()
      .then((lists) => {
        setWatchlists(lists)
        setWatchlist((w) => w ?? lists[0]?.id ?? null)
      })
      .catch(() => setWatchlists([]))
  }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])

  const source: CardSource | null =
    sourceKind === 'portfolio'
      ? portfolio
        ? { kind: 'portfolio', name: portfolio }
        : null
      : sourceKind === 'watchlist'
        ? watchlist != null
          ? { kind: 'watchlist', id: watchlist, name: watchlists?.find((w) => w.id === watchlist)?.name ?? '' }
          : null
        : picked.length
          ? { kind: 'pick', items: picked }
          : null

  // The suggested name follows the choices until the user types their own.
  const suggested =
    kind === 'stock'
      ? stock
        ? `${t(`cards.pin.${pin}`)} · ${stock.symbol}`
        : t(`cards.pin.${pin}`)
      : source?.kind === 'portfolio'
        ? source.name
        : source?.kind === 'watchlist'
          ? source.name
          : t('cards.myStocks')
  const name = titleTouched ? title : suggested

  const portfolioFieldsOk = sourceKind === 'portfolio'
  const usable = fields.filter((f) => portfolioFieldsOk || !PORTFOLIO_FIELDS.includes(f))
  const ready = kind === 'stock' ? !!stock : !!source && usable.length > 0

  function toggleField(f: FieldId) {
    setFields((fs) => (fs.includes(f) ? fs.filter((x) => x !== f) : [...fs, f]))
  }

  function save() {
    if (!ready) return
    const base = { id: initial?.id ?? newCardId(), title: name.trim() || suggested }
    onSave(
      kind === 'stock'
        ? { ...base, kind, stock: stock!, pin }
        : { ...base, kind, source: source!, fields: usable },
    )
  }

  const KINDS: Array<{ value: Kind; icon: 'sort' | 'grid' | 'analyze' }> = [
    { value: 'list', icon: 'sort' },
    { value: 'tiles', icon: 'grid' },
    { value: 'stock', icon: 'analyze' },
  ]

  return (
      <form
        aria-labelledby="card-builder-title"
        onSubmit={(e) => {
          e.preventDefault()
          save()
        }}
        className="space-y-4 rounded-lg border border-accent/60 bg-surface p-4 shadow-card ring-1 ring-accent/20"
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 id="card-builder-title" className="text-sm font-semibold">
              {initial ? t('cards.editTitle') : t('cards.addTitle')}
            </h2>
            <p className="mt-0.5 text-xs text-muted">{t('cards.addIntro')}</p>
          </div>
          <button type="button" onClick={onClose} aria-label={t('cards.cancel')} className="grid h-8 w-8 place-items-center rounded-md text-faint hover:bg-raised hover:text-fg">
            <Icon name="x" />
          </button>
        </div>

        <fieldset>
          <legend className="mb-2 text-xs font-medium text-muted">{t('cards.whatLabel')}</legend>
          <div className="grid gap-2 sm:grid-cols-3">
            {KINDS.map((k) => (
              <button
                key={k.value}
                type="button"
                aria-pressed={kind === k.value}
                onClick={() => setKind(k.value)}
                className={cx(
                  'rounded-lg border p-3 text-start transition-colors',
                  kind === k.value ? 'border-accent bg-accent-soft' : 'border-line hover:border-line-strong',
                )}
              >
                <span className="flex items-center gap-2 text-sm font-medium">
                  <Icon name={k.icon} className="h-4 w-4 text-faint" />
                  {t(`cards.kind.${k.value}`)}
                </span>
                <span className="mt-1 block text-xs text-muted">{t(`cards.kindHint.${k.value}`)}</span>
              </button>
            ))}
          </div>
        </fieldset>

        {kind !== 'stock' ? (
          <>
            <div className="space-y-3">
              <span className="block text-xs font-medium text-muted">{t('cards.whichStocks')}</span>
              <Segmented
                value={sourceKind}
                onChange={(v) => setSourceKind(v as SourceKind)}
                options={[
                  { value: 'portfolio', label: t('cards.source.portfolio') },
                  { value: 'watchlist', label: t('cards.source.watchlist') },
                  { value: 'pick', label: t('cards.source.pick') },
                ]}
              />
              {sourceKind === 'portfolio' &&
                (portfolios && !portfolios.length ? (
                  <p className="text-sm text-muted">{t('cards.noPortfolios')}</p>
                ) : (
                  <Select
                    aria-label={t('cards.source.portfolio')}
                    value={portfolio}
                    onChange={(e) => setPortfolio(e.target.value)}
                    options={(portfolios ?? []).map((p) => ({ value: p, label: p }))}
                  />
                ))}
              {sourceKind === 'watchlist' &&
                (watchlists && !watchlists.length ? (
                  <p className="text-sm text-muted">{t('cards.noWatchlists')}</p>
                ) : (
                  <Select
                    aria-label={t('cards.source.watchlist')}
                    value={watchlist == null ? '' : String(watchlist)}
                    onChange={(e) => setWatchlist(Number(e.target.value))}
                    options={(watchlists ?? []).map((w) => ({ value: String(w.id), label: `${w.name} (${w.count})` }))}
                  />
                ))}
              {sourceKind === 'pick' && (
                <div className="space-y-2">
                  <SymbolSearch
                    value={search}
                    onChange={setSearch}
                    exclude={['mf']}
                    placeholder={t('cards.searchStock')}
                    onSelect={(row) => {
                      setPicked((ps) =>
                        ps.some((p) => p.symbol === row.symbol && p.market === row.market)
                          ? ps
                          : [...ps, { symbol: row.symbol, market: row.market, name: row.name }],
                      )
                      setSearch('')
                    }}
                  />
                  {picked.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {picked.map((p) => (
                        <span key={`${p.market}:${p.symbol}`} className="inline-flex items-center gap-1 rounded-full bg-raised py-0.5 pe-1 ps-2.5 text-xs">
                          <span className="font-mono">{p.symbol}</span>
                          {p.market !== 'us' && <span className="text-faint">{labelFor(MARKETS, p.market)}</span>}
                          <button
                            type="button"
                            onClick={() => setPicked((ps) => ps.filter((x) => x !== p))}
                            aria-label={t('cards.removeStock', { symbol: p.symbol })}
                            className="grid h-5 w-5 place-items-center rounded-full text-faint hover:bg-surface hover:text-fg"
                          >
                            <Icon name="x" className="h-3 w-3" />
                          </button>
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            <fieldset>
              <legend className="mb-2 text-xs font-medium text-muted">{t('cards.details')}</legend>
              <div className="flex flex-wrap gap-1.5">
                {FIELDS.map((f) => {
                  const off = !portfolioFieldsOk && PORTFOLIO_FIELDS.includes(f)
                  const on = fields.includes(f) && !off
                  return (
                    <button
                      key={f}
                      type="button"
                      disabled={off}
                      aria-pressed={on}
                      onClick={() => toggleField(f)}
                      title={off ? t('cards.portfolioOnly') : undefined}
                      className={cx(
                        'rounded-full border px-3 py-1 text-xs transition-colors disabled:cursor-not-allowed disabled:opacity-40',
                        on ? 'border-accent bg-accent-soft text-fg' : 'border-line text-muted hover:border-line-strong hover:text-fg',
                      )}
                    >
                      {on && <span className="me-1 text-faint">{usable.indexOf(f) + 1}</span>}
                      {t(`cards.field.${f}`)}
                    </button>
                  )
                })}
              </div>
              <p className="mt-2 text-xs text-faint">{t('cards.detailsHint')}</p>
            </fieldset>
          </>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t('cards.stock')}>
              {stock ? (
                <span className="flex h-9 items-center justify-between rounded-md border border-line px-3 text-sm">
                  <span>
                    <span className="font-mono font-semibold">{stock.symbol}</span>
                    {stock.name && <span className="ms-2 text-faint">{stock.name}</span>}
                  </span>
                  <button type="button" onClick={() => setStock(null)} className="text-xs text-accent-fg hover:underline">
                    {t('cards.change')}
                  </button>
                </span>
              ) : (
                <SymbolSearch
                  value={search}
                  onChange={setSearch}
                  exclude={['mf']}
                  placeholder={t('cards.searchStock')}
                  onSelect={(row) => {
                    setStock({ symbol: row.symbol, market: row.market, name: row.name })
                    setSearch('')
                  }}
                />
              )}
            </Field>
            <Field label={t('cards.whichCard')}>
              <Select value={pin} onChange={(e) => setPin(e.target.value as PinId)} options={PINS.map((p) => ({ value: p, label: t(`cards.pin.${p}`) }))} />
            </Field>
          </div>
        )}

        <Field label={t('cards.name')}>
          <Input
            value={name}
            maxLength={60}
            onChange={(e) => {
              setTitle(e.target.value)
              setTitleTouched(true)
            }}
          />
        </Field>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
          <div>
            {onRemove && (
              <Button variant="danger" icon="trash" onClick={onRemove}>
                {t('cards.remove')}
              </Button>
            )}
          </div>
          <div className="flex gap-2">
            <Button variant="ghost" onClick={onClose}>
              {t('cards.cancel')}
            </Button>
            <Button type="submit" icon={initial ? 'check' : 'plus'} disabled={!ready}>
              {initial ? t('cards.save') : t('cards.add')}
            </Button>
          </div>
        </div>
      </form>
  )
}
