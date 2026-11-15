import { ColorType, CrosshairMode, createChart } from 'lightweight-charts'
import { cssVar } from './cssVar'

/** The colours every candle chart uses. */
export function chartColors() {
  return {
    up: cssVar('--color-up', '#34d399'),
    down: cssVar('--color-down', '#fb8a8a'),
    faint: cssVar('--color-faint', '#8c95aa'),
    line: cssVar('--color-line', '#2a3142'),
  }
}

/** The shared look of the candle charts (Analyze and Trade): transparent
 * background, only horizontal grid lines, no axis borders. */
export function createCandleChart(el: HTMLElement, intraday: boolean, rightOffset?: number) {
  const { faint, line } = chartColors()
  return createChart(el, {
    autoSize: true,
    layout: { background: { type: ColorType.Solid, color: 'transparent' }, textColor: faint, fontSize: 11 },
    grid: { vertLines: { visible: false }, horzLines: { color: line } },
    rightPriceScale: { borderVisible: false },
    timeScale: { borderVisible: false, timeVisible: intraday, secondsVisible: false, ...(rightOffset != null && { rightOffset }) },
    crosshair: { mode: CrosshairMode.Normal },
  })
}
