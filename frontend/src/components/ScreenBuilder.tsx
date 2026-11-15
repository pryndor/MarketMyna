import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { listScreenMetrics, type CustomScreen, type MetricGroup, type ScreenOp } from '../api/screens'
import { cx } from '../lib/cx'
import { Button, Icon, Input } from './ui'
import { getJSON, setJSON } from '../lib/storage'

const STORE_KEY = 'mm.customScreen'
const MAX_RULES = 12

const DEFAULT_SCREEN: CustomScreen = {
  rules: [],
  sectors: [],
  sort: '',
  descending: true,
  columns: [],
  large_only: false,
}

const OPS: Array<{ value: ScreenOp; label: string }> = [
  { value: '>', label: 'above' },
  { value: '<', label: 'below' },
  { value: 'between', label: 'between' },
  { value: 'top', label: 'in the top %' },
  { value: 'bottom', label: 'in the bottom %' },
  { value: 'below_sector', label: 'below sector median' },
  { value: 'above_sector', label: 'above sector median' },
]

const OP_LIST: MetricGroup[] = [{ group: '', metrics: OPS.map((o) => ({ key: o.value, label: o.label, hint: '' })) }]
const ORDER_LIST: MetricGroup[] = [{ group: '', metrics: [{ key: 'desc', label: 'high first', hint: '' }, { key: 'asc', label: 'low first', hint: '' }] }]

const SELECT =
  'h-8 rounded-lg border border-line bg-canvas px-2 text-xs text-fg focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent-soft'

/** The last screen this browser ran; the default when there is none. */
export function loadScreen(): CustomScreen {
  const saved = getJSON<CustomScreen>(STORE_KEY)
  return saved && Array.isArray(saved.rules) && saved.rules.length ? { ...DEFAULT_SCREEN, ...saved } : DEFAULT_SCREEN
}

const storeScreen = (spec: CustomScreen) => setJSON(STORE_KEY, spec)

type Draft = { field: string; op: ScreenOp; value: string; value2: string }

const BLANK: Draft = { field: '', op: '>', value: '', value2: '' }

/** Rules as editable rows; a screen with none starts as one blank row. */
const toDraft = (spec: CustomScreen): Draft[] =>
  !spec.rules.length ? [BLANK] : spec.rules.map((r) => ({ field: r.field, op: r.op, value: r.value == null ? '' : String(r.value), value2: r.value2 == null ? '' : String(r.value2) }))

const num = (s: string): number | null => (s.trim() === '' || !Number.isFinite(Number(s)) ? null : Number(s))

/** Metric picker: our own list instead of the browser's, so it opens below
 * the box at about half the screen's height with its own scroll (the native
 * list ran up the whole page), stays open until a metric is chosen, and can
 * be searched. Drawn in a portal so a card's overflow cannot clip it. */
function MetricSelect({
  groups,
  value,
  onChange,
  className,
  placeholder,
  label = 'Metric',
  search = true,
  minWidth = 256,
}: {
  groups: MetricGroup[]
  value: string
  onChange: (v: string) => void
  className?: string
  placeholder?: string
  label?: string
  /** Search box on top; off for short lists. */
  search?: boolean
  minWidth?: number
}) {
  const [open, setOpen] = useState(false)
  const [text, setText] = useState('')
  const [box, setBox] = useState<{ left: number; top?: number; bottom?: number; width: number; maxHeight: number } | null>(null)
  const button = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const current = groups.flatMap((g) => g.metrics).find((m) => m.key === value)

  const place = () => {
    const r = button.current?.getBoundingClientRect()
    if (!r) return
    const half = Math.round(window.innerHeight / 2)
    const below = window.innerHeight - r.bottom - 8
    const above = r.top - 8
    const width = Math.max(r.width, minWidth)
    const left = Math.min(r.left, window.innerWidth - width - 8)
    // Below the box unless there is clearly more room above it.
    if (below >= Math.min(half, 260) || below >= above) setBox({ left, top: r.bottom + 4, width, maxHeight: Math.min(half, below) })
    else setBox({ left, bottom: window.innerHeight - r.top + 4, width, maxHeight: Math.min(half, above) })
  }

  useEffect(() => {
    if (!open) return
    place()
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node
      if (!panel.current?.contains(t) && !button.current?.contains(t)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    const onMove = (e: Event) => {
      if (!panel.current?.contains(e.target as Node)) place()
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    window.addEventListener('resize', onMove)
    window.addEventListener('scroll', onMove, true)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
      window.removeEventListener('resize', onMove)
      window.removeEventListener('scroll', onMove, true)
    }
  }, [open])

  useEffect(() => {
    if (open) panel.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.scrollIntoView({ block: 'center' })
  }, [open, box !== null])

  const needle = text.trim().toLowerCase()
  const shown = groups
    .map((g) => ({ ...g, metrics: g.metrics.filter((m) => m.key && (!needle || m.label.toLowerCase().includes(needle) || (m.hint || '').toLowerCase().includes(needle))) }))
    .filter((g) => g.metrics.length)

  const pick = (key: string) => {
    onChange(key)
    setOpen(false)
  }

  return (
    <>
      <button
        ref={button}
        type="button"
        aria-label={label}
        aria-haspopup="listbox"
        aria-expanded={open}
        title={current?.hint}
        onClick={() => {
          setText('')
          setOpen((o) => !o)
        }}
        className={cx(SELECT, 'inline-flex items-center gap-1 text-start', className)}
      >
        <span className={cx('min-w-0 flex-1 truncate', !current?.label && 'text-muted')}>{current?.label || placeholder || 'Choose a metric'}</span>
        <Icon name="chevron" className={cx('h-3 w-3 shrink-0 text-faint transition-transform', open ? '-rotate-90' : 'rotate-90')} />
      </button>
      {open &&
        box &&
        createPortal(
          <div
            ref={panel}
            className="fixed z-[70] flex flex-col overflow-hidden rounded-lg border border-line-strong bg-raised shadow-xl"
            style={{ left: box.left, top: box.top, bottom: box.bottom, width: box.width, maxHeight: box.maxHeight }}
          >
            {search && <div className="border-b border-line p-1.5">
              <input
                autoFocus
                value={text}
                onChange={(e) => setText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && shown[0]) pick(shown[0].metrics[0].key)
                }}
                placeholder="Search metrics…"
                aria-label="Search metrics"
                className="h-7 w-full rounded-md border border-line bg-canvas px-2 text-xs text-fg placeholder:text-faint focus:border-accent focus:outline-none"
              />
            </div>}
            <ul role="listbox" className="min-h-0 flex-1 overflow-y-auto overscroll-contain py-1">
              {shown.map((g) => (
                <li key={g.group || 'none'} className="border-t border-line first:border-t-0">
                  {g.group && (
                    <div className="sticky top-0 z-10 bg-raised px-3 py-1 text-xs font-bold text-accent-fg">{g.group}</div>
                  )}
                  <ul>
                    {g.metrics.map((m) => (
                      <li
                        key={m.key}
                        role="option"
                        aria-selected={m.key === value}
                        title={m.hint}
                        onClick={() => pick(m.key)}
                        className={cx(
                          'flex cursor-pointer items-center gap-2 py-1 pe-3 text-xs leading-5 hover:bg-line',
                          g.group ? 'ps-6' : 'ps-3',
                          m.key === value ? 'font-medium text-fg' : 'text-muted',
                        )}
                      >
                        <span className="min-w-0 flex-1 truncate">{m.label}</span>
                        {m.key === value && <Icon name="check" className="h-3.5 w-3.5 text-accent" />}
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
              {!shown.length && <li className="px-3 py-2 text-xs text-faint">No metric matches</li>}
            </ul>
          </div>,
          document.body,
        )}
    </>
  )
}

/** Own rules for Screens: metric + operator + value, sectors, sort, columns. */
export default function ScreenBuilder({
  spec,
  sectors,
  running,
  onRun,
  onReset,
}: {
  spec: CustomScreen
  /** Sectors seen in the last run of this market. */
  sectors: string[]
  running: boolean
  onRun: (spec: CustomScreen) => void
  /** Reset clears the results too, not only the rules. */
  onReset: () => void
}) {
  const [groups, setGroups] = useState<MetricGroup[]>([])
  const [rules, setRules] = useState<Draft[]>(() => toDraft(spec))
  const [picked, setPicked] = useState<string[]>(spec.sectors)
  const [sort, setSort] = useState(spec.sort ?? '')
  const [descending, setDescending] = useState(spec.descending)
  const [columns, setColumns] = useState<string[]>(spec.columns)
  const [largeOnly, setLargeOnly] = useState(spec.large_only)
  const [problem, setProblem] = useState<string | null>(null)

  useEffect(() => {
    listScreenMetrics().then(setGroups).catch(() => undefined)
  }, [])

  const label = (key: string) => groups.flatMap((g) => g.metrics).find((m) => m.key === key)?.label ?? key
  const hint = (key: string) => groups.flatMap((g) => g.metrics).find((m) => m.key === key)?.hint

  function patch(i: number, change: Partial<Draft>) {
    setRules((rs) => rs.map((r, j) => (j === i ? { ...r, ...change } : r)))
  }

  function run() {
    const out: CustomScreen['rules'] = []
    for (const r of rules) {
      if (!r.field) {
        if (r.value.trim() || r.value2.trim()) return setProblem('Choose a metric for each rule')
        continue
      }
      const value = num(r.value)
      const sectorOp = r.op === 'below_sector' || r.op === 'above_sector'
      if (value == null && !sectorOp) return setProblem(`${label(r.field)}: enter a number`)
      if (r.op === 'between' && num(r.value2) == null) return setProblem(`${label(r.field)}: enter both ends of the range`)
      if ((r.op === 'top' || r.op === 'bottom') && !(value! > 0 && value! <= 100)) return setProblem(`${label(r.field)}: pick a percent from 1 to 100`)
      out.push({ field: r.field, op: r.op, value, ...(r.op === 'between' ? { value2: num(r.value2) } : {}) })
    }
    if (!out.length) return setProblem('Add at least one rule')
    setProblem(null)
    const next: CustomScreen = { rules: out, sectors: picked, sort: sort || out[0].field, descending, columns, large_only: largeOnly }
    storeScreen(next)
    onRun(next)
  }

  const sortOptions = [...new Set([...rules.map((r) => r.field).filter(Boolean), ...columns, 'market_cap', 'price'])]
  const sectorList = [...new Set([...sectors, ...picked])].sort()

  return (
    <div className="space-y-3 rounded-lg border border-line bg-canvas/40 p-3">
      <div className="space-y-2">
        {rules.map((r, i) => {
          const sectorOp = r.op === 'below_sector' || r.op === 'above_sector'
          const pctOp = r.op === 'top' || r.op === 'bottom'
          return (
            <div key={i} className="flex flex-wrap items-center gap-1.5">
              {groups.length ? (
                <MetricSelect groups={groups} value={r.field} onChange={(field) => patch(i, { field })} className="w-44" />
              ) : (
                <span className={cx(SELECT, 'inline-flex w-44 items-center text-muted')}>{r.field}</span>
              )}
              <MetricSelect groups={OP_LIST} value={r.op} onChange={(op) => patch(i, { op: op as ScreenOp })} className="w-40" label="Operator" search={false} minWidth={0} />
              {sectorOp && <span className="text-xs text-faint">×</span>}
              <Input
                value={r.value}
                onChange={(e) => patch(i, { value: e.target.value })}
                onKeyDown={(e) => e.key === 'Enter' && run()}
                placeholder={sectorOp ? '1' : pctOp ? '10' : 'Value'}
                inputMode="decimal"
                className="h-8 w-20 text-xs"
                aria-label="Value"
              />
              {r.op === 'between' && (
                <>
                  <span className="text-xs text-faint">and</span>
                  <Input
                    value={r.value2}
                    onChange={(e) => patch(i, { value2: e.target.value })}
                    onKeyDown={(e) => e.key === 'Enter' && run()}
                    placeholder="Value"
                    inputMode="decimal"
                    className="h-8 w-20 text-xs"
                    aria-label="Upper value"
                  />
                </>
              )}
              {pctOp && <span className="text-xs text-faint">%</span>}
              <button
                type="button"
                onClick={() => setRules((rs) => (rs.length > 1 ? rs.filter((_, j) => j !== i) : [BLANK]))}
                className="rounded p-1 text-faint hover:text-down"
                aria-label="Remove rule"
                title="Remove rule"
              >
                <Icon name="x" className="h-3.5 w-3.5" />
              </button>
              {hint(r.field) && <span className="hidden text-[11px] text-faint lg:inline">{hint(r.field)}</span>}
            </div>
          )
        })}
        {rules.length < MAX_RULES && (
          <button
            type="button"
            onClick={() => setRules((rs) => [...rs, BLANK])}
            className="inline-flex items-center gap-1 text-xs text-accent-fg hover:underline"
          >
            + Add rule
          </button>
        )}
      </div>

      {sectorList.length > 0 && (
        <div className="space-y-1">
          <div className="text-xs font-medium text-muted">
            Sectors <span className="font-normal text-faint">{picked.length ? `${picked.length} picked` : 'all'}</span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {sectorList.map((s) => (
              <button
                key={s}
                type="button"
                aria-pressed={picked.includes(s)}
                onClick={() => setPicked((p) => (p.includes(s) ? p.filter((x) => x !== s) : [...p, s]))}
                className={cx(
                  'rounded-full border px-2.5 py-0.5 text-[11px]',
                  picked.includes(s) ? 'border-accent bg-accent-soft text-fg' : 'border-line text-muted hover:border-line-strong hover:text-fg',
                )}
              >
                {s}
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs">
        <label className="flex items-center gap-1.5 text-muted">
          Sort by
          <MetricSelect
            groups={[{ group: '', metrics: sortOptions.map((k) => ({ key: k, label: label(k), hint: hint(k) ?? '' })) }]}
            value={sort || rules.find((r) => r.field)?.field || 'market_cap'}
            onChange={setSort}
            className="w-36"
            label="Sort by"
            search={false}
            minWidth={0}
          />
          <MetricSelect groups={ORDER_LIST} value={descending ? 'desc' : 'asc'} onChange={(v) => setDescending(v === 'desc')} className="w-28" label="Sort order" search={false} minWidth={0} />
        </label>
        <label className="flex items-center gap-1.5 text-muted">
          Show also
          {groups.length > 0 && (
            <MetricSelect
              groups={groups}
              value=""
              placeholder="add a column…"
              className="w-40"
              onChange={(k) => k && !columns.includes(k) && setColumns((c) => [...c, k])}
            />
          )}
        </label>
        {columns.map((c) => (
          <span key={c} className="inline-flex items-center gap-1 rounded-full border border-line px-2 py-0.5 text-[11px] text-muted">
            {label(c)}
            <button type="button" onClick={() => setColumns((cs) => cs.filter((x) => x !== c))} aria-label={`Remove ${label(c)} column`} className="hover:text-down">
              <Icon name="x" className="h-3 w-3" />
            </button>
          </span>
        ))}
        <label className="flex items-center gap-1.5 text-muted">
          <input type="checkbox" checked={largeOnly} onChange={(e) => setLargeOnly(e.target.checked)} className="h-3.5 w-3.5 accent-[var(--color-accent)]" />
          Largest 100 only
        </label>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <Button size="sm" icon="filter" loading={running} onClick={run}>
          Run screen
        </Button>
        {problem && <span className="text-xs text-down">{problem}</span>}
        <button
          type="button"
          onClick={() => {
            setRules(toDraft(DEFAULT_SCREEN))
            setPicked([])
            setSort(DEFAULT_SCREEN.sort ?? '')
            setDescending(true)
            setColumns([])
            setLargeOnly(false)
            setProblem(null)
            storeScreen(DEFAULT_SCREEN)
            onReset()
          }}
          className="text-xs text-muted hover:text-fg"
        >
          Reset
        </button>
      </div>
    </div>
  )
}
