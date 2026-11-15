import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode, type RefObject } from 'react'
import { useTranslation } from 'react-i18next'
import { cx } from '../lib/cx'
import { useSession } from '../lib/session'
import { getJSON, setJSON } from '../lib/storage'
import { BoardItemContext, type BoardItemControls } from '../lib/board'
import { cardTitle } from '../lib/cardExport'
import { useCustomCards, type CustomCardSpec, type PinId } from '../lib/customCards'
import CardMenu from './CardMenu'
import CustomCard from './custom/CustomCard'
import type { CardPreset } from './custom/CardBuilder'
import type { CardTemplate } from './custom/CardShelf'
import { Icon } from './ui'

const CardBuilder = lazy(() => import('./custom/CardBuilder'))
const CardShelf = lazy(() => import('./custom/CardShelf'))

/** Pinned Analyze cards that need the full width (tables, charts). */
const WIDE_PINS = new Set<PinId>(['chart', 'technical', 'peers', 'estimates', 'statements'])
const NO_CARDS: CustomCardSpec[] = []

// Packed board on laptops: the grid has tiny rows and every card is placed
// by hand, so no card leaves an empty block under or beside it.
//  - Full-width cards split the board into runs of half cards.
//  - Inside a run each card goes to the shorter column (masonry, in board
//    order). The last card of the shorter column fills the space down to
//    the next full-width card: first its scrolling list grows to show more
//    rows; only a small leftover gap stretches the card itself, so a card
//    never shows a big empty block under its content.
//  - A half card stays half width even with nothing beside it, so the
//    Full width / Half width button always does what it says.
// One column on phones keeps the normal flow.
const ROW = 4 // px, grid-auto-rows on lg
const GAP = 16 // px between cards, top to bottom
const LG = '(min-width: 1024px)'
// A leftover gap up to this size stretches the card (its border reaches the
// line); a bigger one stays as space below the card.
const STRETCH_MAX = 64 // px

/** Grows the card's scrolling lists by up to `px` to show more rows; returns
 * how much they grew. */
function growLists(it: HTMLElement, px: number) {
  let grown = 0
  for (const box of it.querySelectorAll<HTMLElement>('[data-scrollbox]')) {
    const room = box.scrollHeight - box.clientHeight
    if (room <= 0) continue
    const add = Math.min(room, px - grown)
    box.style.setProperty('--grow', `${add}px`)
    grown += add
    if (grown >= px) break
  }
  return grown
}

function packBoard(el: HTMLElement, lg: boolean) {
  const all = [...el.children] as HTMLElement[]
  for (const it of all) {
    it.style.gridColumn = ''
    it.style.gridRow = ''
    it.style.minHeight = ''
    delete it.dataset.stretch
  }
  for (const box of el.querySelectorAll<HTMLElement>('[data-scrollbox]')) box.style.removeProperty('--grow')
  if (!lg) return
  // Skip the expanded card (fixed on top of the page) and empty, hidden slots.
  const live = all.filter((it) => !it.classList.contains('fixed') && it.offsetParent !== null)
  // Split into full-width cards and runs of half cards first; a lone half
  // card gets the full width before it is measured (wider = shorter).
  const groups: HTMLElement[][] = []
  let run: HTMLElement[] = []
  for (const it of live) {
    if (it.dataset.wide == null) run.push(it)
    else {
      if (run.length) groups.push(run)
      groups.push([it])
      run = []
    }
  }
  if (run.length) groups.push(run)
  for (const g of groups) if (g.length === 1 && g[0].dataset.wide != null) g[0].style.gridColumn = '1 / -1'
  const span = new Map(live.map((it) => [it, Math.max(1, Math.ceil((it.getBoundingClientRect().height + GAP) / ROW))]))
  let top = 1 // grid row line where the next group starts
  for (const g of groups) {
    if (g.length === 1 && g[0].dataset.wide != null) {
      g[0].style.gridRow = `${top} / span ${span.get(g[0])}`
      top += span.get(g[0])!
    } else {
      const bottom = [top, top]
      const last: [HTMLElement, number][] = []
      for (const it of g) {
        const c = bottom[0] <= bottom[1] ? 0 : 1
        it.style.gridColumn = String(c + 1)
        it.style.gridRow = `${bottom[c]} / span ${span.get(it)}`
        last[c] = [it, bottom[c]]
        bottom[c] += span.get(it)!
      }
      const end = Math.max(...bottom)
      bottom.forEach((b, c) => {
        if (b >= end || !last[c]) return
        const [it, start] = last[c]
        const rows = end - start
        it.style.gridRow = `${start} / span ${rows}`
        const target = rows * ROW - GAP
        const gap = target - it.getBoundingClientRect().height
        const left = gap - growLists(it, gap)
        if (left > 0 && left <= STRETCH_MAX) {
          it.style.minHeight = `${target}px`
          it.dataset.stretch = ''
        }
      })
      top = end
    }
  }
}

function useMasonry(grid: RefObject<HTMLDivElement | null>) {
  useLayoutEffect(() => {
    const el = grid.current
    if (!el) return
    const media = window.matchMedia(LG)
    let frame = 0
    const pack = () => packBoard(el, media.matches)
    // Sizes change while cards load; pack once per frame, after layout.
    const later = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(pack)
    }
    const sizes = new ResizeObserver(later)
    const observeCards = () => {
      for (const c of el.children) {
        sizes.observe(c)
        // The card itself too: a stretched slot keeps its height while the
        // card inside grows or shrinks.
        for (const k of c.querySelectorAll(':scope > [data-card] > *')) sizes.observe(k)
      }
    }
    const watch = () => {
      sizes.disconnect()
      observeCards()
      pack()
    }
    // Cards come and go (add, hide, draft, edit) or change width: watch again.
    const kids = new MutationObserver(watch)
    kids.observe(el, { childList: true })
    // A card swaps its loading placeholder for its content (a new element):
    // watch the new one too, or it grows unnoticed and overlaps the card
    // below. Observing an element fires once, which repacks the board.
    let swapFrame = 0
    const swaps = new MutationObserver(() => {
      cancelAnimationFrame(swapFrame)
      swapFrame = requestAnimationFrame(observeCards)
    })
    swaps.observe(el, { childList: true, subtree: true })
    const widths = new MutationObserver(later)
    widths.observe(el, { subtree: true, attributes: true, attributeFilter: ['data-wide'] })
    media.addEventListener('change', pack)
    watch()
    return () => {
      cancelAnimationFrame(frame)
      cancelAnimationFrame(swapFrame)
      sizes.disconnect()
      kids.disconnect()
      swaps.disconnect()
      widths.disconnect()
      media.removeEventListener('change', pack)
    }
  }, [grid])
}

/** A page's cards as a board the user arranges: two columns on laptops (one
 * on phones). Drag a card by the grip in its header to any place, switch it
 * between half and full width, or expand it to the whole screen. The order
 * and widths are remembered per user and per board on this browser; "Reset
 * layout" brings back the default. The controls appear in each card's own
 * header (CardHeader reads BoardItemContext), so cards need no changes. */

export type BoardItem = {
  id: string
  node: ReactNode
  /** Full width by default (tables, charts that need room). */
  wide?: boolean
  /** Name in the "Hidden cards" list (falls back to the card's heading). */
  title?: string
  /** A card of settings, not data: no freshness dot or Refresh. */
  noRefresh?: boolean
}

type Layout = { order: string[]; wide: Record<string, boolean>; hidden?: string[]; names?: Record<string, string> }

const KEY = 'marketmyna.board'

function readLayout(key: string): Layout | null {
  const v = getJSON<Layout>(key)
  return v && Array.isArray(v.order) && v.wide && typeof v.wide === 'object' ? v : null
}

export default function CardBoard({
  board,
  items: given,
  empty,
}: {
  board: string
  items: BoardItem[]
  /** Shown when the board has no cards at all (a board of only the user's own cards). */
  empty?: ReactNode
}) {
  const { t } = useTranslation('app')
  const userId = useSession((s) => s.me?.id ?? 'guest')
  // The user's own cards on this board ("+ Add card"), after the page's cards.
  const userKey = String(userId)
  const loadCards = useCustomCards((s) => s.load)
  const saveCard = useCustomCards((s) => s.save)
  const removeCard = useCustomCards((s) => s.remove)
  const mine = useCustomCards((s) => s.byUser[userKey]?.[board]) ?? NO_CARDS
  useEffect(() => {
    loadCards(userKey)
  }, [loadCards, userKey])
  // "+ Add card" opens the shelf of card types above the board; a type that
  // still needs a choice lands as a draft with its settings inside it, and
  // "Edit card" opens the settings inside the card itself. No pop-up.
  const [shelf, setShelf] = useState(false)
  const [draft, setDraft] = useState<{ preset: CardPreset; at?: { id: string; after: boolean } } | null>(null)
  const [editing, setEditing] = useState<string | null>(null)
  const [carry, setCarry] = useState<{ tpl: CardTemplate; x: number; y: number } | null>(null)
  const dropRef = useRef<{ id: string; after: boolean } | null>(null)
  const overGrid = useRef(false)
  const pressed = useRef(false)
  const gridRef = useRef<HTMLDivElement>(null)
  useMasonry(gridRef)
  const draftRef = useRef<HTMLDivElement>(null)
  const items: BoardItem[] = [
    ...given,
    ...mine.map((c) => ({
      id: c.id,
      title: c.title,
      wide: c.kind !== 'stock' || (c.pin != null && WIDE_PINS.has(c.pin)),
      node: <CustomCard spec={c} />,
    })),
  ]
  const isMine = (id: string) => mine.find((c) => c.id === id)
  const storageKey = `${KEY}.${userId}.${board}`
  const [saved, setSaved] = useState<Layout | null>(() => readLayout(storageKey))
  const [shownKey, setShownKey] = useState(storageKey)
  if (shownKey !== storageKey) {
    // Another board or user: load its layout during render (no effect needed).
    setShownKey(storageKey)
    setSaved(readLayout(storageKey))
  }
  const [dragging, setDragging] = useState<string | null>(null)
  const [drop, setDrop] = useState<{ id: string; after: boolean } | null>(null)
  const [expanded, setExpanded] = useState<string | null>(null)
  // Refresh remounts a card (new key) so it fetches again; loadedAt is when
  // each card last mounted, for the freshness dot in its header.
  const [versions, setVersions] = useState<Record<string, number>>({})
  const [loadedAt, setLoadedAt] = useState<Record<string, number>>({})
  const [showHidden, setShowHidden] = useState(false)
  const slots = useRef(new Map<string, HTMLElement>())
  // Cards whose own CardHeader shows the controls (see BoardItemControls).
  const [headed, setHeaded] = useState<Record<string, number>>({})
  const claimers = useMemo(() => new Map<string, () => () => void>(), [])
  const claimFor = (id: string) => {
    let fn = claimers.get(id)
    if (!fn) {
      fn = () => {
        setHeaded((h) => ({ ...h, [id]: (h[id] ?? 0) + 1 }))
        return () => setHeaded((h) => ({ ...h, [id]: (h[id] ?? 1) - 1 }))
      }
      claimers.set(id, fn)
    }
    return fn
  }

  // Saved order first (ids still present), then any new cards in default order.
  const ids = items.map((i) => i.id)
  const order = useMemo(() => {
    const known = (saved?.order ?? []).filter((id) => ids.includes(id))
    return [...known, ...ids.filter((id) => !known.includes(id))]
    // ids is derived from items; joining keeps the memo stable across renders.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [saved, ids.join('|')])
  const byId = new Map(items.map((i) => [i.id, i]))
  const isWide = (id: string) => saved?.wide[id] ?? !!byId.get(id)?.wide
  const custom = !!saved
  const hidden = (saved?.hidden ?? []).filter((id) => ids.includes(id))
  const mountedAt = useRef(Date.now())
  const loadedOf = (id: string) => loadedAt[id] ?? mountedAt.current

  const save = useCallback(
    (next: Layout) => {
      setSaved(next)
      setJSON(storageKey, next)
    },
    [storageKey],
  )

  // Esc leaves the expanded card.
  useEffect(() => {
    if (!expanded) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setExpanded(null)
    document.addEventListener('keydown', onKey)
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = ''
    }
  }, [expanded])

  const layoutNow = (): Layout => ({ order, wide: Object.fromEntries(order.map((id) => [id, isWide(id)])), hidden, names: saved?.names })

  const setHidden = (next: string[], names?: Record<string, string>) => {
    save({ ...layoutNow(), hidden: next, ...(names && { names: { ...saved?.names, ...names } }) })
    if (!next.length) setShowHidden(false)
  }

  const move = (id: string, target: string, after: boolean) => {
    if (id === target) return
    const rest = order.filter((x) => x !== id)
    const at = rest.indexOf(target) + (after ? 1 : 0)
    rest.splice(at, 0, id)
    save({ ...layoutNow(), order: rest })
  }

  // Dragging with pointer events (mouse, pen and touch alike): the grip
  // captures the pointer; the card under it decides where the drop goes.
  const startDrag = (id: string, e: ReactPointerEvent<HTMLElement>) => {
    if (e.button !== 0) return
    e.preventDefault()
    e.currentTarget.setPointerCapture(e.pointerId)
    setDragging(id)
  }

  // Near the top or bottom edge while dragging, the page scrolls, so a
  // card can go to a place further down (or up) than the screen shows.
  const pointer = useRef<{ x: number; y: number } | null>(null)
  const moving = !!dragging || !!carry
  useEffect(() => {
    if (!moving) return
    const id = window.setInterval(() => {
      const p = pointer.current
      if (!p) return
      const edge = 70
      const dy = p.y < edge ? -(edge - p.y) / 2 : p.y > window.innerHeight - edge ? (p.y - (window.innerHeight - edge)) / 2 : 0
      if (dy) window.scrollBy(0, dy)
    }, 16)
    return () => window.clearInterval(id)
  }, [moving])

  const dragMove = (e: ReactPointerEvent<HTMLElement>) => {
    if (!dragging) return
    pointer.current = { x: e.clientX, y: e.clientY }
    const el = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>(`[data-board="${storageKey}"]`)
    const id = el?.dataset.item
    if (!el || !id || id === dragging) return setDrop(null)
    const r = el.getBoundingClientRect()
    // Wide cards: before / after by height; half cards: by the side.
    const after = isWide(id) ? e.clientY > r.top + r.height / 2 : e.clientX > r.left + r.width / 2
    if (drop?.id !== id || drop.after !== after) setDrop({ id, after })
  }

  // A new card's place: before / after the card it was dropped on.
  const placeAt = (newId: string, at: { id: string; after: boolean }) => {
    const ids = order.filter((x) => x !== newId)
    const i = ids.indexOf(at.id)
    ids.splice(i < 0 ? ids.length : i + (at.after ? 1 : 0), 0, newId)
    save({ ...layoutNow(), order: ids })
  }

  const place = (tpl: CardTemplate, at?: { id: string; after: boolean }) => {
    if (tpl.off) return
    setShelf(false)
    if (tpl.make) {
      const card = tpl.make()
      saveCard(userKey, board, card)
      if (at) placeAt(card.id, at)
    } else if (tpl.preset) {
      setDraft({ preset: tpl.preset, at })
    }
  }

  // A card type pressed on the shelf: moving it over the board shows where
  // it will land (same marker as moving a card); letting go there adds it.
  const shelfPress = (tpl: CardTemplate, e: ReactPointerEvent) => {
    if (e.button !== 0) return
    const start = { x: e.clientX, y: e.clientY }
    let moved = false
    const onMove = (ev: PointerEvent) => {
      if (!moved && Math.hypot(ev.clientX - start.x, ev.clientY - start.y) < 6) return
      moved = true
      pointer.current = { x: ev.clientX, y: ev.clientY }
      setCarry({ tpl, x: ev.clientX, y: ev.clientY })
      const under = document.elementFromPoint(ev.clientX, ev.clientY)
      overGrid.current = !!under && !!gridRef.current?.contains(under)
      const el = under?.closest<HTMLElement>(`[data-board="${storageKey}"]`)
      const id = el?.dataset.item
      let next: { id: string; after: boolean } | null = null
      if (el && id) {
        const r = el.getBoundingClientRect()
        next = { id, after: isWide(id) ? ev.clientY > r.top + r.height / 2 : ev.clientX > r.left + r.width / 2 }
      }
      dropRef.current = next
      setDrop(next)
    }
    const onUp = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onUp)
      if (moved) {
        pressed.current = true
        setTimeout(() => (pressed.current = false), 0)
        if (dropRef.current || overGrid.current) place(tpl, dropRef.current ?? undefined)
      }
      pointer.current = null
      dropRef.current = null
      overGrid.current = false
      setCarry(null)
      setDrop(null)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onUp)
  }

  // Bring a new draft into view.
  useEffect(() => {
    if (draft) draftRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [draft])

  const draftSlot = draft && (
    <div key="__draft" ref={draftRef} data-wide className="@container min-w-0 lg:col-span-2 lg:self-start">
      <Suspense fallback={null}>
        <CardBuilder
          preset={draft.preset}
          onClose={() => setDraft(null)}
          onSave={(card) => {
            saveCard(userKey, board, card)
            if (draft.at) placeAt(card.id, draft.at)
            setDraft(null)
          }}
        />
      </Suspense>
    </div>
  )

  const endDrag = () => {
    pointer.current = null
    if (dragging && drop) move(dragging, drop.id, drop.after)
    setDragging(null)
    setDrop(null)
  }

  return (
    <div>
      <div className="-mt-1 mb-2 flex flex-wrap items-center justify-end gap-x-4 gap-y-1">
          <button
            type="button"
            onClick={() => setShelf((v) => !v)}
            aria-expanded={shelf}
            className="inline-flex items-center gap-1 text-xs font-medium text-accent-fg hover:underline"
          >
            <Icon name="plus" className="h-3.5 w-3.5" />
            {t('cards.addButton')}
          </button>
          {hidden.length > 0 && (
            <span className="relative">
              <button type="button" onClick={() => setShowHidden((v) => !v)} aria-expanded={showHidden} className="text-xs text-faint hover:text-fg">
                {t('board.hiddenCount', { count: hidden.length })}
              </button>
              {showHidden && (
                <span className="absolute end-0 z-30 mt-1 flex w-60 flex-col rounded-lg border border-line bg-surface p-1 shadow-xl">
                  {hidden.map((id) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setHidden(hidden.filter((x) => x !== id))}
                      className="flex items-center justify-between gap-2 rounded-md px-3 py-1.5 text-start text-sm hover:bg-raised"
                    >
                      <span className="truncate">{byId.get(id)?.title ?? saved?.names?.[id] ?? id}</span>
                      <span className="shrink-0 text-xs text-accent-fg">{t('board.show')}</span>
                    </button>
                  ))}
                  <button type="button" onClick={() => setHidden([])} className="rounded-md px-3 py-1.5 text-start text-xs text-muted hover:bg-raised">
                    {t('board.showAll')}
                  </button>
                </span>
              )}
            </span>
          )}
          {custom && (
            <button
              type="button"
              onClick={() => {
                setSaved(null)
                setJSON(storageKey, null)
              }}
              className="hidden text-xs text-faint hover:text-fg lg:inline"
            >
              {t('board.reset')}
            </button>
          )}
      </div>
      {shelf && (
        <Suspense fallback={null}>
          <CardShelf onPick={(tpl) => !pressed.current && place(tpl)} onPress={shelfPress} onClose={() => setShelf(false)} />
        </Suspense>
      )}
      {!items.length && !draft && !shelf && (
        <button
          type="button"
          onClick={() => setShelf(true)}
          className="flex w-full flex-col items-center gap-2 rounded-lg border border-dashed border-line-strong p-8 text-center hover:border-accent"
        >
          <Icon name="plus" className="h-6 w-6 text-accent-fg" />
          {empty ?? <span className="text-sm text-muted">{t('cards.addButton')}</span>}
        </button>
      )}
      <div ref={gridRef} className="grid grid-cols-1 gap-4 lg:auto-rows-[4px] lg:grid-cols-2 lg:gap-y-0">
        {order.flatMap((id) => {
          const item = byId.get(id)
          if (!item || hidden.includes(id)) return []
          const mineCard = isMine(id)
          const wide = isWide(id)
          const big = expanded === id
          const controls: BoardItemControls = {
            wide,
            expanded: big,
            grip: {
              onPointerDown: (e) => startDrag(id, e),
              onPointerMove: dragMove,
              onPointerUp: endDrag,
              onPointerCancel: () => {
                setDragging(null)
                setDrop(null)
              },
            },
            toggleWide: () => save({ ...layoutNow(), wide: { ...layoutNow().wide, [id]: !wide } }),
            toggleExpand: () => setExpanded(big ? null : id),
            claimHeader: claimFor(id),
            loadedAt: loadedOf(id),
            noRefresh: item.noRefresh,
            refresh: () => {
              setVersions((v) => ({ ...v, [id]: (v[id] ?? 0) + 1 }))
              setLoadedAt((l) => ({ ...l, [id]: Date.now() }))
            },
            hide: () => {
              if (big) setExpanded(null)
              const el = slots.current.get(id)
              setHidden([...hidden, id], el ? { [id]: cardTitle(el) } : undefined)
            },
            element: () => slots.current.get(id) ?? null,
            edit: mineCard ? () => setEditing(id) : undefined,
          }
          const slot = (
            <div
              key={id}
              ref={(el) => {
                if (el) slots.current.set(id, el)
                else slots.current.delete(id)
              }}
              data-board={storageKey}
              data-item={id}
              data-wide={wide || undefined}
              className={cx(
                // The card's own width drives its layout (container queries:
                // @md / @3xl inside the cards), not the screen's.
                // A card with nothing to show hides its slot (its content box is empty).
                // A stretched slot (see packBoard) lets its card fill the height.
                'group/card @container min-w-0 has-[>[data-card]:empty]:hidden lg:self-start',
                'data-stretch:flex data-stretch:flex-col data-stretch:[&>[data-card]>*:last-child]:grow',
                !big && 'relative',
                wide && 'lg:col-span-2',
                dragging === id && 'opacity-50 ring-2 ring-accent/60 rounded-lg',
                // Expanded: lists show every row (the whole screen is the card's).
                big && 'fixed inset-3 z-50 overflow-auto rounded-lg bg-canvas shadow-2xl sm:inset-6 [&>div>section]:min-h-full [&_[data-scrollbox]]:max-h-none!',
              )}
            >
              {drop?.id === id && (
                <span
                  aria-hidden
                  className={cx(
                    'pointer-events-none absolute z-10 rounded bg-accent',
                    wide
                      ? cx('inset-x-0 h-1', drop.after ? '-bottom-2.5' : '-top-2.5')
                      : cx('inset-y-0 w-1', drop.after ? '-end-2.5' : '-start-2.5'),
                  )}
                />
              )}
              {editing === id && mineCard ? (
                <Suspense fallback={null}>
                  <CardBuilder
                    initial={mineCard}
                    onClose={() => setEditing(null)}
                    onSave={(card) => {
                      saveCard(userKey, board, card)
                      setEditing(null)
                    }}
                    onRemove={() => {
                      removeCard(userKey, board, id)
                      setEditing(null)
                    }}
                  />
                </Suspense>
              ) : (
                <>
                  <div data-card className="contents">
                    <BoardItemContext.Provider key={versions[id] ?? 0} value={controls}>
                      {item.node}
                    </BoardItemContext.Provider>
                  </div>
                  {!headed[id] && <CornerControls controls={controls} />}
                </>
              )}
            </div>
          )
          if (draft?.at?.id !== id) return [slot]
          return draft.at.after ? [slot, draftSlot] : [draftSlot, slot]
        })}
        {draft && (!draft.at || !order.includes(draft.at.id)) && draftSlot}
      </div>
      {carry && (
        <div
          aria-hidden
          className="pointer-events-none fixed z-50 rounded-md border border-accent/50 bg-surface px-2.5 py-1 text-[13px] font-medium text-fg shadow-card"
          style={{ left: carry.x + 12, top: carry.y + 12 }}
        >
          {carry.tpl.label}
        </div>
      )}
      {expanded && <div className="fixed inset-0 z-40 bg-black/60" onClick={() => setExpanded(null)} aria-hidden />}
    </div>
  )
}

/** For a card without a CardHeader (its own custom top): the same grip,
 * width and expand buttons, on the card's top-right corner (laptops). */
function CornerControls({ controls }: { controls: BoardItemControls }) {
  const { t } = useTranslation('app')
  const btn = 'grid h-7 w-7 place-items-center rounded-md text-faint hover:bg-raised hover:text-fg'
  return (
    <div className="absolute end-2 top-2 z-10 hidden items-center gap-0.5 rounded-md border border-line bg-surface/95 px-0.5 opacity-0 shadow-sm transition-opacity group-hover/card:opacity-100 focus-within:opacity-100 lg:flex">
      {!controls.expanded && (
        <button type="button" {...controls.grip} title={t('board.drag')} aria-label={t('board.drag')} className={cx(btn, 'cursor-grab touch-none active:cursor-grabbing')}>
          <Icon name="grip" className="h-4 w-4" />
        </button>
      )}
      {!controls.expanded && (
        <button type="button" onClick={controls.toggleWide} title={controls.wide ? t('board.half') : t('board.full')} aria-label={controls.wide ? t('board.half') : t('board.full')} className={btn}>
          <Icon name={controls.wide ? 'half' : 'full'} className="h-4 w-4" />
        </button>
      )}
      <button type="button" onClick={controls.toggleExpand} title={controls.expanded ? t('board.shrink') : t('board.expand')} aria-label={controls.expanded ? t('board.shrink') : t('board.expand')} className={btn}>
        <Icon name={controls.expanded ? 'shrink' : 'expand'} className="h-4 w-4" />
      </button>
      <CardMenu controls={controls} />
    </div>
  )
}
