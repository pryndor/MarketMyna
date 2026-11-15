/** Read what a card shows into export tables, straight from its rendered
 * content, so every card on a board can be exported without its own code:
 * each <table> becomes a table; otherwise label / value pairs (<dl>) become
 * one two-column table; otherwise the card's lines of text. */

import type { ExportTable } from './exporter'

const clean = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim()

/** Visible text only (hidden helpers, sr-only labels and buttons left out). */
function textOf(el: Element): string {
  const copy = el.cloneNode(true) as Element
  copy.querySelectorAll('button, svg, .sr-only, [aria-hidden="true"], script, style').forEach((n) => n.remove())
  return clean(copy.textContent)
}

function fromTable(table: HTMLTableElement, title: string): ExportTable | null {
  const rows = Array.from(table.rows)
  if (!rows.length) return null
  const headRow = table.tHead?.rows[0] ?? (rows[0].querySelector('th') && !rows[0].querySelector('td') ? rows[0] : null)
  const body = rows.filter((r) => r !== headRow && r.cells.length)
  const width = Math.max(headRow?.cells.length ?? 0, ...body.map((r) => r.cells.length))
  if (!width) return null
  const labels = Array.from({ length: width }, (_, i) => (headRow?.cells[i] ? textOf(headRow.cells[i]) : '') || `Column ${i + 1}`)
  const columns = labels.map((label, i) => ({ key: `c${i}`, label }))
  const data = body
    .map((r) => Object.fromEntries(columns.map((c, i) => [c.key, r.cells[i] ? textOf(r.cells[i]) : ''])))
    .filter((r) => Object.values(r).some(Boolean))
  return data.length ? { title: clean(table.caption?.textContent) || title, columns, rows: data } : null
}

function fromPairs(root: Element, title: string): ExportTable | null {
  const rows: Array<{ label: string; value: string }> = []
  root.querySelectorAll('dl').forEach((dl) => {
    dl.querySelectorAll('dt').forEach((dt) => {
      const dd = dt.nextElementSibling
      if (dd?.tagName === 'DD') rows.push({ label: textOf(dt), value: textOf(dd) })
    })
  })
  if (!rows.length) return null
  return { title, columns: [{ key: 'label', label: 'Item' }, { key: 'value', label: 'Value' }], rows }
}

function fromText(root: Element, title: string): ExportTable | null {
  // Button, link-button and icon labels are controls, not content.
  const controls = new Set(
    Array.from(root.querySelectorAll<HTMLElement>('button, [role="button"], [role="menuitem"], a:has(> svg), select, .sr-only'))
      .flatMap((el) => (el.innerText || el.textContent || '').split('\n'))
      .map(clean)
      .filter(Boolean),
  )
  const lines = (root instanceof HTMLElement ? root.innerText : root.textContent ?? '')
    .split('\n')
    .map(clean)
    .filter((line) => line && !controls.has(line))
  if (!lines.length) return null
  return { title, columns: [{ key: 'text', label: title }], rows: lines.map((text) => ({ text })) }
}

export function cardTitle(card: Element): string {
  const h = card.querySelector('h2, h3')
  if (!h) return clean(card.querySelector('[data-section]')?.getAttribute('data-section')) || 'Card'
  // The heading's own words, without badges inside it (a score chip, a
  // count); a heading wrapped in one span is read through it.
  const ownText = (el: Element) =>
    clean(Array.from(el.childNodes).filter((n) => n.nodeType === Node.TEXT_NODE).map((n) => n.textContent).join(' '))
  const own = ownText(h) || (h.firstElementChild ? ownText(h.firstElementChild) : '')
  return own || clean(h.textContent) || 'Card'
}

export function cardTables(card: Element): ExportTable[] {
  const title = cardTitle(card)
  const tables = Array.from(card.querySelectorAll('table'))
    .map((t) => fromTable(t, title))
    .filter((t): t is ExportTable => !!t)
  if (tables.length) return tables
  const pairs = fromPairs(card, title)
  if (pairs) return [pairs]
  const text = fromText(card.querySelector('section') ?? card, title)
  if (!text) return []
  // Drop the header line(s) the text pass picked up (title and description).
  const head = card.querySelector('section > header')
  const skip = new Set(head ? (head as HTMLElement).innerText.split('\n').map(clean).filter(Boolean) : [])
  skip.add(title)
  const rows = (text.rows as Array<{ text: string }>).filter((r) => !skip.has(r.text))
  return rows.length ? [{ ...text, rows }] : []
}

/** The card as plain text: tables as tab-separated lines (pastes into a
 * spreadsheet), pairs as "label: value". */
export function cardText(card: Element): string {
  const out: string[] = [cardTitle(card)]
  for (const t of cardTables(card)) {
    if (t.columns.length > 1) out.push(t.columns.map((c) => c.label).join('\t'))
    for (const r of t.rows as Array<Record<string, string>>) out.push(t.columns.map((c) => r[c.key] ?? '').join('\t'))
    out.push('')
  }
  return out.join('\n').trim()
}
