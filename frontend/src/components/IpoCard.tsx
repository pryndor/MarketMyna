import { getIpos, type IpoItem } from '../api/macro'
import { cx } from '../lib/cx'
import { shortDate } from '../lib/format'
import { useInsight } from '../lib/insight'
import InsightLoader from './InsightLoader'

/** New share issues for one market: offer open / close, pricing and listing
 * days, price band and size. Server side src/services/ipo_calendar.py; the
 * same dates feed the "IPOs" event type (reminders and event alerts). Facts
 * only: no view on whether to apply. */

const STAGE: Record<string, { word: string; tone: string }> = {
  open: { word: 'Open now', tone: 'text-up' },
  upcoming: { word: 'Upcoming', tone: 'text-accent-fg' },
  closed: { word: 'Offer closed', tone: 'text-muted' },
  priced: { word: 'Priced', tone: 'text-muted' },
  listed: { word: 'Listed', tone: 'text-muted' },
  filed: { word: 'Filed', tone: 'text-muted' },
}

const COVERED_TEXT = 'India (main board and SME), US, China A, Australia, UK and Hong Kong'

function dates(i: IpoItem): string {
  const bits: string[] = []
  if (i.market === 'china_a' && i.opens) bits.push(`Subscription ${shortDate(i.opens)}`)
  else {
    if (i.opens) bits.push(`Opens ${shortDate(i.opens)}`)
    if (i.closes) bits.push(`Closes ${shortDate(i.closes)}`)
  }
  if (i.price_date) bits.push(`${i.stage === 'priced' ? 'Priced' : 'Pricing'} ${shortDate(i.price_date)}`)
  if (i.lists) bits.push(`Lists ${shortDate(i.lists)}`)
  else if (i.lists_text) bits.push(`Lists ${i.lists_text}`)
  if (!bits.length && i.filed) bits.push(`Filed ${shortDate(i.filed)}`)
  return bits.join(' · ') || 'Date not announced'
}

export default function IpoCard({ market }: { market: string }) {
  const { data, error } = useInsight((signal) => getIpos(market, signal), [market], 30 * 60_000)
  const items = data?.items ?? []

  return (
    <div>
      <div className="px-5 py-3">
        <h2 className="text-sm font-semibold">IPOs</h2>
        <p className="text-xs text-muted">
          New share issues: offer dates, price and listing day. Turn on "IPOs" under Events to get them in your
          reminders and event alerts.
        </p>
      </div>
      <div className="px-5 pb-4">
        {error && <p className="text-sm text-down">{error}</p>}
        {!data && !error && <InsightLoader className="min-h-40" steps={['Reading the IPO lists…']} />}
        {data && !data.covered && (
          <p className="text-sm text-muted">No IPO list for this market yet. Covered: {COVERED_TEXT}.</p>
        )}
        {data?.error && <p className="mb-2 text-xs text-warn">{data.error}</p>}
        {data?.note && <p className="mb-2 text-xs text-muted">{data.note}</p>}
        {data?.covered && !items.length && <p className="text-sm text-muted">No IPOs in the list right now.</p>}
        {items.length > 0 && (
          <ul className="divide-y divide-line">
            {items.map((i) => {
              const stage = STAGE[i.stage ?? ''] ?? null
              return (
                <li key={`${i.symbol ?? ''}:${i.company}`} className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 py-2">
                  <span className="min-w-0 flex-1 text-sm font-medium">
                    {i.company}
                    {i.symbol && <span className="ms-1.5 text-xs text-muted">{i.symbol}</span>}
                  </span>
                  {stage && <span className={cx('text-xs font-medium', stage.tone)}>{stage.word}</span>}
                  <span className="basis-full text-xs text-muted">
                    {dates(i)}
                    {i.price && ` · Price ${i.price}`}
                    {i.size && ` · Size ${i.size}`}
                    {i.board && ` · ${i.board}`}
                    {i.exchange && i.exchange !== i.board && ` · ${i.exchange}`}
                  </span>
                  {i.about && <span className="basis-full text-xs text-muted">{i.about}</span>}
                </li>
              )
            })}
          </ul>
        )}
      </div>
    </div>
  )
}
