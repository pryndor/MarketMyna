import type { PinId, StockRef } from '../../lib/customCards'
import DcfCard from '../DcfCard'
import DividendsCard from '../DividendsCard'
import EarningsCard from '../EarningsCard'
import EstimatesCard from '../EstimatesCard'
import FinancialStatements from '../FinancialStatements'
import PeersCard from '../PeersCard'
import PriceChart from '../PriceChart'
import SectorStrip from '../SectorStrip'
import ShariahCard from '../ShariahCard'
import SocialSentimentCard from '../SocialSentimentCard'
import StockOverview from '../StockOverview'
import TradingActivity from '../TradingActivity'
import ValuationMeter from '../ValuationMeter'
import { Card, CardBody, CardHeader } from '../ui'

/** One Analyze card for a fixed stock, so it can sit on any board (loaded
 * on demand: these cards are only needed when someone pins one). */
export default function PinnedCard({ stock, pin }: { stock: StockRef; pin: PinId }) {
  const { market } = stock
  // Indian shares: the cards read the base symbol (RELIANCE, not RELIANCE.NS).
  const symbol = market === 'india' ? stock.symbol.toUpperCase().replace(/\.(NS|BO)$/, '') : stock.symbol
  const p = { symbol, market }
  switch (pin) {
    case 'chart':
      return (
        <Card section="Price chart">
          <CardHeader title="Price chart" description="Price history for the period you pick" />
          <CardBody>
            <PriceChart {...p} />
          </CardBody>
        </Card>
      )
    case 'activity':
      return <TradingActivity {...p} />
    case 'sector':
      return <SectorStrip {...p} />
    case 'technical':
    case 'risk':
    case 'news':
      return <StockOverview {...p} parts={[pin]} />
    case 'fundamentals':
      return <StockOverview {...p} investor parts={['fundamentals']} />
    case 'meter':
      return <ValuationMeter {...p} />
    case 'dcf':
      return <DcfCard {...p} />
    case 'peers':
      return <PeersCard {...p} />
    case 'estimates':
      return <EstimatesCard {...p} />
    case 'dividends':
      return <DividendsCard {...p} />
    case 'earnings':
      return <EarningsCard {...p} />
    case 'statements':
      return <FinancialStatements {...p} />
    case 'ethical':
      return <ShariahCard {...p} />
    case 'mood':
      return <SocialSentimentCard {...p} />
  }
}
