import { cardTitle } from './cardExport'
import { cssVar } from './cssVar'

/** A board card as a PNG, the way it looks on screen, with a slim MarketMyna
 * footer (name, site, date). The card's own buttons (grip, size, menu:
 * anything marked data-noshot) are left out. html-to-image lets the browser
 * draw the card itself, so every colour and layout matches the page. */

const FOOTER = 34 // css px

function cardNode(slot: HTMLElement): HTMLElement {
  // The slot holds the card inside a display:contents wrapper; picture the card itself.
  const inner = slot.querySelector<HTMLElement>(':scope > [data-card] > *')
  return inner ?? slot
}

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => resolve(null)
    img.src = src
  })
}

async function cardCanvas(slot: HTMLElement, ratio = 2): Promise<HTMLCanvasElement> {
  const { toCanvas } = await import('html-to-image')
  const node = cardNode(slot)
  const surface = cssVar('--color-surface', '#ffffff')
  // While shooting, sliding descriptions (Ticker) stand still and wrap, so
  // the picture shows them in full.
  document.documentElement.classList.add('shooting')
  const shot = await toCanvas(node, {
    pixelRatio: ratio,
    backgroundColor: surface,
    skipFonts: true, // system fonts only: nothing to embed
    filter: (n) => !(n instanceof HTMLElement && n.dataset.noshot != null),
  }).finally(() => document.documentElement.classList.remove('shooting'))
  const out = document.createElement('canvas')
  out.width = shot.width
  out.height = shot.height + FOOTER * ratio
  const ctx = out.getContext('2d')!
  ctx.fillStyle = surface
  ctx.fillRect(0, 0, out.width, out.height)
  ctx.drawImage(shot, 0, 0)
  // Footer: logo, name and site on the left, the date on the right.
  const y = shot.height
  ctx.fillStyle = cssVar('--color-line', '#e3e7ed')
  ctx.fillRect(0, y, out.width, ratio)
  const mid = y + (FOOTER * ratio) / 2
  let x = 12 * ratio
  const logo = await loadImage('/favicon.png')
  if (logo) {
    const s = 18 * ratio
    ctx.drawImage(logo, x, mid - s / 2, s, s)
    x += s + 8 * ratio
  }
  ctx.textBaseline = 'middle'
  ctx.font = `600 ${12 * ratio}px Inter, "Segoe UI", system-ui, sans-serif`
  ctx.fillStyle = cssVar('--color-fg', '#0b101b')
  ctx.fillText('MarketMyna', x, mid)
  x += ctx.measureText('MarketMyna').width + 8 * ratio
  ctx.font = `${11 * ratio}px Inter, "Segoe UI", system-ui, sans-serif`
  ctx.fillStyle = cssVar('--color-muted', '#384152')
  ctx.fillText('marketmyna.com', x, mid)
  const when = new Date().toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
  // Which stock the card is about (the page marks it with data-shot-context).
  const about = document.querySelector<HTMLElement>('[data-shot-context]')?.dataset.shotContext
  ctx.textAlign = 'right'
  ctx.fillText(about ? `${about} · ${when}` : when, out.width - 12 * ratio, mid)
  return out
}

export async function cardPng(slot: HTMLElement, ratio = 2): Promise<Blob> {
  const canvas = await cardCanvas(slot, ratio)
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('No image'))), 'image/png'))
}

/** File name from the card's heading: "Valuation-2026-11-07.png". */
export function cardFileName(slot: HTMLElement): string {
  const title = cardTitle(slot).replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'card'
  return `${title}-${new Date().toISOString().slice(0, 10)}.png`
}
