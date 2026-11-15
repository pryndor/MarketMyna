import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import type { BoardItemControls } from '../lib/board'
import { cardTables, cardText, cardTitle } from '../lib/cardExport'
import { cardFileName, cardPng } from '../lib/cardImage'
import { saveBlob } from '../lib/files'
import { cx } from '../lib/cx'
import { exportTables, type ExportFormat } from '../lib/exporter'
import { errorMessage } from '../lib/format'
import { toast } from '../lib/toast'
import { Icon, Spinner } from './ui'

/** What the ⋮ menu needs: the card's element; the rest only on a board
 * (refresh, hide) or for the user's own cards (edit). */
export type CardMenuControls = Pick<BoardItemControls, 'element'> &
  Partial<Pick<BoardItemControls, 'refresh' | 'noRefresh' | 'hide' | 'edit'>>

/** Minutes since the card loaded, re-read once a minute. */
function useAge(since: number) {
  const [now, setNow] = useState(() => Date.now())
  // After a refresh `since` is newer than `now` until the next tick: 0 min.
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 30_000)
    return () => window.clearInterval(id)
  }, [since])
  return Math.max(0, Math.floor((now - since) / 60_000))
}

/** A small dot by the card title: green while the card's data is fresh
 * (loaded under 15 minutes ago), amber up to an hour, grey after. Clicking
 * it loads the card again. */
export function FreshDot({ controls }: { controls: BoardItemControls }) {
  const { t } = useTranslation('app')
  const mins = useAge(controls.loadedAt)
  const label = mins < 1 ? t('board.loadedNow') : t('board.loadedAgo', { count: mins })
  const tone = mins < 15 ? 'bg-up' : mins < 60 ? 'bg-warn' : 'bg-faint'
  return (
    <button
      type="button"
      data-noshot
      onClick={controls.refresh}
      title={`${label} - ${t('board.refresh')}`}
      aria-label={`${label}. ${t('board.refresh')}`}
      className="grid h-5 w-5 shrink-0 place-items-center rounded-full hover:bg-raised"
    >
      <span className={cx('h-1.5 w-1.5 rounded-full', tone)} />
    </button>
  )
}

const FORMATS: ExportFormat[] = ['xlsx', 'csv', 'pdf']

/** The ⋮ menu on a board card: refresh, export what it shows (Excel, CSV,
 * PDF), copy it as text, hide it. */
export default function CardMenu({ controls }: { controls: CardMenuControls }) {
  const { t } = useTranslation('app')
  // The open menu floats on the page (portal, fixed position), so a short
  // card (overflow hidden) never clips it and the card below never covers it.
  const [pos, setPos] = useState<CSSProperties | null>(null)
  const open = pos != null
  const setOpen = (on: boolean) => setPos(on ? place() : null)
  const [busy, setBusy] = useState<ExportFormat | 'image' | 'copyImage' | null>(null)
  const ref = useRef<HTMLDivElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)

  /** Below the ⋮ button, or above it when the space below is short. */
  function place(): CSSProperties | null {
    const r = ref.current?.getBoundingClientRect()
    if (!r) return null
    const width = 224 // w-56
    const rtl = document.documentElement.dir === 'rtl'
    const left = Math.min(Math.max(8, rtl ? r.left : r.right - width), window.innerWidth - width - 8)
    const below = window.innerHeight - r.bottom - 12
    const above = r.top - 12
    return below >= 320 || below >= above
      ? { left, top: r.bottom + 4, maxHeight: below }
      : { left, bottom: window.innerHeight - r.top + 4, maxHeight: above }
  }

  useEffect(() => {
    if (!open) return
    const inside = (n: EventTarget | null) => n instanceof Node && (!!ref.current?.contains(n) || !!menuRef.current?.contains(n))
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !inside(e.target)) setPos(null)
    }
    // The page moved under a fixed menu: close it (scrolling the menu itself is fine).
    const moved = (e: Event) => !inside(e.target) && setPos(null)
    const resized = () => setPos(null)
    document.addEventListener('mousedown', close)
    document.addEventListener('keydown', close)
    window.addEventListener('scroll', moved, true)
    window.addEventListener('resize', resized)
    return () => {
      document.removeEventListener('mousedown', close)
      document.removeEventListener('keydown', close)
      window.removeEventListener('scroll', moved, true)
      window.removeEventListener('resize', resized)
    }
  }, [open])

  async function run(format: ExportFormat) {
    const el = controls.element()
    if (!el) return
    setBusy(format)
    try {
      const tables = cardTables(el)
      if (!tables.some((x) => x.rows.length)) {
        toast.info(t('export.nothing'))
        return
      }
      await exportTables(format, cardTitle(el), tables)
      setOpen(false)
    } catch (err) {
      toast.error(t('export.failed', { error: errorMessage(err) }))
    } finally {
      setBusy(null)
    }
  }

  async function copy() {
    const el = controls.element()
    if (!el) return
    try {
      await navigator.clipboard.writeText(cardText(el))
      toast.success(t('board.copied'))
    } catch {
      toast.error(t('board.copyFailed'))
    }
    setOpen(false)
  }

  /** The card as a PNG: saved as a file, or put on the clipboard to paste
   * into a chat (where the browser allows writing images). */
  async function image(copyIt: boolean) {
    const el = controls.element()
    if (!el) return
    setBusy(copyIt ? 'copyImage' : 'image')
    try {
      if (copyIt) {
        // The promise goes to the clipboard at once, so Safari keeps the click's permission.
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': cardPng(el) })])
        toast.success(t('board.imageCopied'))
      } else {
        saveBlob(await cardPng(el), cardFileName(el))
      }
      setOpen(false)
    } catch (err) {
      toast.error(t('board.imageFailed', { error: errorMessage(err) }))
    } finally {
      setBusy(null)
    }
  }

  const item = 'flex w-full items-center gap-2.5 rounded-md px-3 py-1.5 text-start text-sm hover:bg-raised disabled:opacity-60'
  return (
    <div ref={ref} data-noshot className="relative">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-haspopup="menu"
        aria-expanded={open}
        title={t('board.more')}
        aria-label={t('board.more')}
        className="grid h-7 w-7 place-items-center rounded-md text-faint hover:bg-raised hover:text-fg"
      >
        <Icon name="more" className="h-4 w-4" />
      </button>
      {pos && createPortal(
        <div ref={menuRef} role="menu" data-noshot style={pos} className="fixed z-[60] w-56 overflow-y-auto rounded-lg border border-line bg-surface p-1 shadow-xl">
          {controls.refresh && !controls.noRefresh && (
            <button
              type="button"
              role="menuitem"
              className={item}
              onClick={() => {
                controls.refresh?.()
                setOpen(false)
              }}
            >
              <Icon name="refresh" className="h-4 w-4 text-faint" />
              {t('board.refresh')}
            </button>
          )}
          {controls.edit && (
            <button
              type="button"
              role="menuitem"
              className={item}
              onClick={() => {
                setOpen(false)
                controls.edit?.()
              }}
            >
              <Icon name="pencil" className="h-4 w-4 text-faint" />
              {t('cards.edit')}
            </button>
          )}
          <div className="my-1 border-t border-line" />
          <p className="px-3 pb-0.5 pt-1 text-[11px] uppercase tracking-wide text-faint">{t('export.button')}</p>
          {FORMATS.map((f) => (
            <button key={f} type="button" role="menuitem" disabled={busy != null} onClick={() => run(f)} className={item}>
              <Icon name="download" className="h-4 w-4 text-faint" />
              <span className="flex-1">{t(`board.format.${f}`)}</span>
              {busy === f && <Spinner />}
            </button>
          ))}
          <button type="button" role="menuitem" onClick={copy} className={item}>
            <Icon name="copy" className="h-4 w-4 text-faint" />
            {t('board.copy')}
          </button>
          <button type="button" role="menuitem" disabled={busy != null} onClick={() => void image(false)} className={item}>
            <Icon name="image" className="h-4 w-4 text-faint" />
            <span className="flex-1">{t('board.downloadImage')}</span>
            {busy === 'image' && <Spinner />}
          </button>
          {typeof ClipboardItem !== 'undefined' && (
            <button type="button" role="menuitem" disabled={busy != null} onClick={() => void image(true)} className={item}>
              <Icon name="image" className="h-4 w-4 text-faint" />
              <span className="flex-1">{t('board.copyImage')}</span>
              {busy === 'copyImage' && <Spinner />}
            </button>
          )}
          {controls.hide && (
            <>
              <div className="my-1 border-t border-line" />
              <button
                type="button"
                role="menuitem"
                className={item}
                onClick={() => {
                  setOpen(false)
                  controls.hide?.()
                }}
              >
                <Icon name="eyeOff" className="h-4 w-4 text-faint" />
                {t('board.hide')}
              </button>
            </>
          )}
        </div>,
        document.body,
      )}
    </div>
  )
}

/** The ⋮ menu for a card that is not on a board (tool pages such as Trade,
 * where the layout is fixed): export, copy and picture. Turned on per page
 * with CardTools (components/ui.tsx). */
export function StandaloneCardMenu({ element }: { element: () => HTMLElement | null }) {
  return <CardMenu controls={{ element }} />
}
