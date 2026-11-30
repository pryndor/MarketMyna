import { useEffect, useState } from 'react'
import { getFundScorecard, type FundScorecard as Card } from '../api/listings'
import { cx } from '../lib/cx'
import { Skeleton } from './ui'

const TONE: Record<string, { dot: string; ring: string }> = {
  up: { dot: 'bg-up', ring: 'border-up/30' },
  warn: { dot: 'bg-warn', ring: 'border-warn/40' },
  neutral: { dot: 'bg-faint', ring: 'border-line' },
}

/** MarketMyna scorecard: six plain facts about the fund (consistency, losing
 * periods, price swings, worst fall, risk-adjusted, fee). Colour marks how a
 * figure compares; there is no score, star or verdict. */
export default function FundScorecard({ code }: { code: string }) {
  const [data, setData] = useState<Card | null | undefined>(undefined)

  useEffect(() => {
    const controller = new AbortController()
    setData(undefined)
    getFundScorecard(code, controller.signal)
      .then(setData)
      .catch(() => !controller.signal.aborted && setData(null))
    return () => controller.abort()
  }, [code])

  if (data === null || (data && data.status !== 'ok')) return null
  return (
    <section className="rounded-xl border border-line bg-canvas p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-sm font-semibold">MarketMyna scorecard</h3>
        <span className="text-[11px] text-faint">Facts, not a rating</span>
      </div>
      {data === undefined ? (
        <div className="mt-3 grid gap-2 sm:grid-cols-2">
          {Array.from({ length: 6 }, (_, i) => (
            <Skeleton key={i} className="h-14" />
          ))}
        </div>
      ) : (
        <>
          <ul className="mt-3 grid gap-2 sm:grid-cols-2">
            {data.lines.map((l) => {
              const t = TONE[l.tone] ?? TONE.neutral
              return (
                <li key={l.key} className={cx('flex gap-2.5 rounded-lg border bg-surface px-3 py-2', t.ring)}>
                  <span className={cx('mt-1.5 h-2 w-2 shrink-0 rounded-full', t.dot)} aria-hidden="true" />
                  <div className="min-w-0">
                    <div className="text-[11px] text-muted">{l.label}</div>
                    <div className="text-sm">{l.text}</div>
                  </div>
                </li>
              )
            })}
          </ul>
          <p className="mt-2 text-[11px] text-faint">
            Green: compares well with its benchmark or category. Amber: worth a closer look. Grey: in between. {data.note}
          </p>
        </>
      )}
    </section>
  )
}
