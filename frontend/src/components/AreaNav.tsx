import { useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { cx } from '../lib/cx'
import { useSession } from '../lib/session'
import { Icon, type IconName } from './ui'
import { getJSON, getText, setJSON, setText } from '../lib/storage'

/** One menu entry of an area (Markets, Analyze): the rail on wide screens or a chip in the phone row. */
export function NavItem({
  selected,
  icon,
  label,
  onClick,
  rail,
  extra,
}: {
  selected: boolean
  icon: IconName
  label: string
  onClick: () => void
  rail: boolean
  /** A status mark after the label (a spinner while the AI runs). */
  extra?: ReactNode
}) {
  return (
    <button
      type="button"
      aria-current={selected ? 'page' : undefined}
      onClick={onClick}
      className={cx(
        'flex items-center gap-2 whitespace-nowrap rounded-lg text-[13px] font-medium transition-colors',
        rail ? 'w-full px-2.5 py-1.5 text-start' : 'shrink-0 border px-2.5 py-1.5',
        selected
          ? cx('bg-accent-soft text-fg', rail ? 'ring-1 ring-accent/40' : 'border-accent/50')
          : cx('text-muted hover:bg-raised/60 hover:text-fg', !rail && 'border-line'),
      )}
    >
      <Icon name={icon} className={cx('h-3.5 w-3.5', selected ? 'text-accent' : 'text-faint')} />
      {label}
      {extra && <span className="ms-auto flex items-center ps-1">{extra}</span>}
    </button>
  )
}

/** A group of menu entries under a heading (rail) or after a divider (phone row). */
export function NavGroup({ label, rail, children }: { label: string; rail: boolean; children: ReactNode }) {
  return (
    <div className={rail ? 'pt-3' : 'flex shrink-0 items-center gap-1.5 border-s border-line ps-1.5'}>
      {rail && <div className="px-2.5 pb-1 text-[11px] font-semibold uppercase tracking-wide text-faint">{label}</div>}
      {children}
    </div>
  )
}

/** An area (Markets, Analyze) with its own menu: on laptops the `top` node
 * (OverflowTabs) above the open part, on phones a scrolling row of chips. */
export function AreaLayout({ label, nav, top, children }: { label: string; nav: (rail: boolean) => ReactNode; top: ReactNode; children: ReactNode }) {
  return (
    <div>
      <nav aria-label={label} className="-mx-4 mb-4 flex gap-1.5 overflow-x-auto px-4 pb-1 sm:-mx-6 sm:px-6 lg:hidden">
        {nav(false)}
      </nav>
      <div className="mb-4 hidden lg:block">{top}</div>
      <div className="min-w-0">{children}</div>
    </div>
  )
}

export type TabItem = { id: string; label: string; icon: IconName; group?: string }

/** One row of tabs; the ones that don't fit the width go under "More",
 * grouped. Widths are measured, so it adapts to the screen and to each
 * language's label lengths. The open tab, when it sits under More, names
 * the More button. */
const TIP_KEY = 'marketmyna.tip.drag'

function readOrder(key: string | null): string[] | null {
  const v = key ? getJSON<unknown>(key) : null
  return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : null
}

/** Tabs across the top; the ones that don't fit go under More. With
 * `storageKey` the user can drag any tab (also one under More) to any place;
 * the order is remembered per user on this browser, and the tabs that fit
 * follow it, so dragging one in front brings it out of More. */
export function OverflowTabs({
  label,
  items: given,
  groups,
  active,
  onSelect,
  moreLabel,
  storageKey,
}: {
  label: string
  items: TabItem[]
  /** Group id -> heading, in menu order (used under More). */
  groups: { id: string; label: string }[]
  active: string
  onSelect: (id: string) => void
  moreLabel: string
  /** Lets the user reorder the tabs by dragging; saved under this name. */
  storageKey?: string
}) {
  const { t } = useTranslation('app')
  const userId = useSession((st) => st.me?.id ?? 'guest')
  const orderKey = storageKey ? `marketmyna.tabs.${userId}.${storageKey}` : null
  const [saved, setSaved] = useState<string[] | null>(() => readOrder(orderKey))
  const [shownKey, setShownKey] = useState(orderKey)
  if (shownKey !== orderKey) {
    setShownKey(orderKey)
    setSaved(readOrder(orderKey))
  }
  // Saved order first (ids still offered), then any new tabs in their default place.
  const items = useMemo(() => {
    if (!saved) return given
    const byId = new Map(given.map((i) => [i.id, i]))
    const out = saved.filter((id) => byId.has(id)).map((id) => byId.get(id)!)
    for (const [n, i] of given.entries()) {
      if (out.includes(i)) continue
      // Put a new tab after the one it follows by default.
      const prev = given[n - 1]
      const at = prev ? out.indexOf(prev) + 1 : 0
      out.splice(at, 0, i)
    }
    return out
  }, [given, saved])

  // Drag to reorder (pointer events: mouse, pen, touch). A press that moves
  // more than a few pixels is a drag; a plain press is still a click.
  const press = useRef<{ id: string; x: number; y: number; moved: boolean } | null>(null)
  const justDragged = useRef(false)
  const [drag, setDrag] = useState<{ id: string; x: number; y: number } | null>(null)
  const [over, setOverState] = useState<{ id: string; after: boolean } | null>(null)
  const overRef = useRef<{ id: string; after: boolean } | null>(null)
  const setOver = (o: { id: string; after: boolean } | null) => {
    overRef.current = o
    setOverState(o)
  }

  function startPress(e: ReactPointerEvent, id: string) {
    if (!orderKey || e.button !== 0) return
    press.current = { id, x: e.clientX, y: e.clientY, moved: false }
    const move = (ev: PointerEvent) => {
      const p = press.current
      if (!p) return
      if (!p.moved && Math.hypot(ev.clientX - p.x, ev.clientY - p.y) < 6) return
      p.moved = true
      setDrag({ id: p.id, x: ev.clientX, y: ev.clientY })
      const el = (document.elementFromPoint(ev.clientX, ev.clientY) as HTMLElement | null)?.closest<HTMLElement>('[data-tab-id]')
      const target = el?.dataset.tabId
      if (!el || !target || target === p.id) return setOver(null)
      const r = el.getBoundingClientRect()
      const after = el.dataset.tabMenu ? ev.clientY > r.top + r.height / 2 : ev.clientX > r.left + r.width / 2
      setOver({ id: target, after })
    }
    const up = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
      const p = press.current
      press.current = null
      const o = overRef.current
      if (p?.moved) {
        justDragged.current = true
        setTimeout(() => (justDragged.current = false), 0)
        if (o && orderKey) {
          const ids = items.map((i) => i.id).filter((id) => id !== p.id)
          ids.splice(ids.indexOf(o.id) + (o.after ? 1 : 0), 0, p.id)
          setSaved(ids)
          setJSON(orderKey, ids)
        }
      }
      setDrag(null)
      setOver(null)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
  }

  function choose(id: string) {
    if (justDragged.current) return
    onSelect(id)
  }

  function resetOrder() {
    if (!orderKey) return
    setSaved(null)
    setJSON(orderKey, null)
  }

  /** Props that make a tab draggable and show where a dragged tab will land. */
  const dnd = (id: string, menu = false) =>
    orderKey
      ? {
          'data-tab-id': id,
          'data-tab-menu': menu ? '1' : undefined,
          onPointerDown: (e: ReactPointerEvent) => startPress(e, id),
          title: t('board.dragTab'),
        }
      : {}
  const mark = (id: string, menu = false) => {
    if (!drag) return undefined
    if (drag.id === id) return 'opacity-40'
    if (over?.id !== id) return undefined
    if (menu) return over.after ? 'shadow-[inset_0_-2px_0_var(--color-accent)]' : 'shadow-[inset_0_2px_0_var(--color-accent)]'
    return over.after ? 'shadow-[inset_-2px_0_0_var(--color-accent)]' : 'shadow-[inset_2px_0_0_var(--color-accent)]'
  }

  // A one-time tip that tabs and cards can be dragged (both pages, this browser).
  const [tip, setTip] = useState(() => !!orderKey && !getText(TIP_KEY))
  const closeTip = () => {
    setTip(false)
    setText(TIP_KEY, '1')
  }
  // Someone who drags has found it: no tip needed.
  useEffect(() => {
    if (drag && tip) closeTip()
    // closeTip only writes the flag and hides the tip.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [drag, tip])

  const rowRef = useRef<HTMLDivElement>(null)
  const measureRef = useRef<HTMLDivElement>(null)
  const moreRef = useRef<HTMLDivElement>(null)
  const [fit, setFit] = useState(items.length)
  const [open, setOpen] = useState(false)
  const key = items.map((i) => i.id + i.label).join('|')

  // How many tabs fit: the hidden copy holds every tab at its natural width.
  useLayoutEffect(() => {
    const row = rowRef.current
    const measure = measureRef.current
    if (!row || !measure) return
    const calc = () => {
      const widths = [...measure.children].map((c) => (c as HTMLElement).offsetWidth)
      const more = widths.pop() ?? 0
      const room = row.clientWidth
      const total = widths.reduce((a, b) => a + b, 0)
      if (total <= room) return setFit(widths.length)
      let used = more
      let n = 0
      while (n < widths.length && used + widths[n] <= room) used += widths[n++]
      setFit(n)
    }
    calc()
    const ro = new ResizeObserver(calc)
    ro.observe(row)
    return () => ro.disconnect()
  }, [key])

  // Close More on a click outside or Esc.
  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => !moreRef.current?.contains(e.target as Node) && setOpen(false)
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  const shown = items.slice(0, fit)
  const rest = items.slice(fit)
  const activeInRest = rest.find((i) => i.id === active)
  const tab = (selected: boolean) =>
    cx(
      'inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap px-3 py-2 text-[13px] font-medium transition-colors',
      selected ? 'text-fg shadow-[inset_0_-2px_0_var(--color-accent)]' : 'text-muted hover:text-fg',
    )

  return (
    <div className="relative border-b border-line">
      {/* Off-screen copy for measuring (same classes as the real tabs). */}
      <div ref={measureRef} aria-hidden className="pointer-events-none invisible absolute flex h-0 overflow-hidden">
        {items.map((i) => (
          <span key={i.id} className={tab(false)}>
            <Icon name={i.icon} className="h-3.5 w-3.5" />
            {i.label}
          </span>
        ))}
        <span className={tab(false)}>
          {moreLabel} <Icon name="chevron" className="h-3 w-3 rotate-90" />
        </span>
      </div>
      <nav ref={rowRef} aria-label={label} className="flex min-w-0 items-end">
        {shown.map((i) => (
          <button
            key={i.id}
            type="button"
            aria-current={i.id === active ? 'page' : undefined}
            onClick={() => choose(i.id)}
            {...dnd(i.id)}
            className={cx(
              tab(i.id === active),
              orderKey && 'group/tab select-none cursor-grab active:cursor-grabbing',
              mark(i.id),
            )}
          >
            {orderKey ? (
              // On hover the tab's icon turns into a grip: it can be dragged.
              <span className="relative h-3.5 w-3.5 shrink-0">
                <Icon
                  name={i.icon}
                  className={cx('absolute inset-0 h-3.5 w-3.5 transition-opacity group-hover/tab:opacity-0', i.id === active ? 'text-accent' : 'text-faint')}
                />
                <Icon name="grip" className="absolute inset-0 h-3.5 w-3.5 text-accent-fg opacity-0 transition-opacity group-hover/tab:opacity-100" />
              </span>
            ) : (
              <Icon name={i.icon} className={cx('h-3.5 w-3.5', i.id === active ? 'text-accent' : 'text-faint')} />
            )}
            {i.label}
          </button>
        ))}
        {rest.length > 0 && (
          <div ref={moreRef} className="relative">
            <button
              type="button"
              aria-haspopup="menu"
              aria-expanded={open}
              onClick={() => setOpen((o) => !o)}
              // Always "More" (its width is what the row was measured with): picking
              // from the list opens that view without moving it into the row; only
              // dragging it onto the row puts it there. Underlined while one of its
              // views is open; the open view is marked inside the list.
              title={activeInRest?.label}
              className={cx(tab(!!activeInRest), !activeInRest && 'text-accent-fg')}
            >
              {moreLabel}
              <Icon name="chevron" className={cx('h-3 w-3 transition-transform', open ? '-rotate-90' : 'rotate-90')} />
            </button>
            {open && (
              <div role="menu" className="absolute end-0 top-full z-30 mt-1 max-h-[70vh] w-60 overflow-y-auto rounded-lg border border-line-strong bg-surface py-1 shadow-card">
                {groups.map((g) => {
                  const list = rest.filter((i) => (i.group ?? '') === g.id)
                  if (!list.length) return null
                  return (
                    <div key={g.id}>
                      {g.label && <div className="px-3 pt-2 pb-1 text-[10px] font-semibold tracking-wide text-faint uppercase">{g.label}</div>}
                      {list.map((i) => (
                        <button
                          key={i.id}
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            if (justDragged.current) return
                            setOpen(false)
                            onSelect(i.id)
                          }}
                          {...dnd(i.id, true)}
                          className={cx(
                            'flex w-full items-center gap-2 px-3 py-1.5 text-start text-[13px]',
                            orderKey && 'group/tab select-none cursor-grab active:cursor-grabbing',
                            i.id === active ? 'bg-accent-soft text-fg' : 'text-muted hover:bg-raised hover:text-fg',
                            mark(i.id, true),
                          )}
                        >
                          <Icon name={i.icon} className="h-3.5 w-3.5 text-faint" />
                          <span className="flex-1">{i.label}</span>
                          {orderKey && <Icon name="grip" className="h-3.5 w-3.5 text-faint opacity-0 transition-opacity group-hover/tab:opacity-100" />}
                        </button>
                      ))}
                    </div>
                  )
                })}
                {saved && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setOpen(false)
                      resetOrder()
                    }}
                    className="mt-1 flex w-full items-center gap-2 border-t border-line px-3 py-1.5 text-start text-[12px] text-faint hover:bg-raised hover:text-fg"
                  >
                    <Icon name="refresh" className="h-3.5 w-3.5" />
                    {t('board.resetTabs')}
                  </button>
                )}
              </div>
            )}
          </div>
        )}
        {saved && rest.length === 0 && (
          <button
            type="button"
            onClick={resetOrder}
            title={t('board.resetTabs')}
            aria-label={t('board.resetTabs')}
            className="ms-auto mb-1.5 grid h-6 w-6 shrink-0 place-items-center rounded text-faint hover:bg-raised hover:text-fg"
          >
            <Icon name="refresh" className="h-3.5 w-3.5" />
          </button>
        )}
      </nav>
      {tip && (
        <div className="absolute start-0 top-full z-20 mt-2 flex max-w-md items-start gap-2 rounded-lg border border-accent/40 bg-surface px-3 py-2 text-xs shadow-card">
          <Icon name="grip" className="mt-0.5 h-4 w-4 shrink-0 text-accent-fg" />
          <span className="text-muted">{t('board.dragTip')}</span>
          <button type="button" onClick={closeTip} className="shrink-0 font-medium text-accent-fg hover:underline">
            {t('board.gotIt')}
          </button>
        </div>
      )}
      {drag && (
        <div
          aria-hidden
          className="pointer-events-none fixed z-50 rounded-md border border-accent/50 bg-surface px-2.5 py-1 text-[13px] font-medium text-fg shadow-card"
          style={{ left: drag.x + 12, top: drag.y + 12 }}
        >
          {items.find((i) => i.id === drag.id)?.label}
        </div>
      )}
    </div>
  )
}
