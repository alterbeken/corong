import { KpiStrip, KpiTile } from '../../components/Kpi'
import { formatNumber, formatPercent } from '../../lib/format'
import { t } from '../../lib/i18n'
import { Comparison } from '../reports/Comparison'
import { formats, type Comparable } from '../reports/metrics'
import type { OverviewReport } from '../reports/queries'

interface KpisProps {
  report: OverviewReport
  comparable: Comparable
}

type Won = NonNullable<OverviewReport['current']['won_in_period']>

// What was sold in this period, also to leads of a period before. An API from before does not
// know it yet.
function WonThen({ now, before }: { now?: Won | undefined; before?: Won | undefined }) {
  if (now === undefined) return null
  const { leads, without_value: missing } = now
  const sums = (won: Won) => ({
    // Written like the figure above it, or the two are hard to compare.
    value: formats.rupiah(won.revenue_idr),
    count: formatNumber(won.leads),
  })
  return (
    <div className="mt-3 text-hutan-teks">
      <p>{leads === 0 ? t('kpi.nothingWon') : t('kpi.wonInPeriod', sums(now))}</p>
      {missing > 0 && <p>{t('kpi.wonWithoutValue', { count: formatNumber(missing) })}</p>}
      {before !== undefined && before.leads > 0 && <p>{t('kpi.wonBefore', sums(before))}</p>}
    </div>
  )
}

export function Kpis({ report: { current, previous }, comparable }: KpisProps) {
  const { leads, won, closed_win_rate: closed, won_without_value: missing } = current
  return (
    <KpiStrip three>
      <KpiTile label={t('metric.leads')} value={formatNumber(leads)}>
        {previous !== undefined && (
          <Comparison kind="count" value={leads} before={previous.leads} comparable={comparable} />
        )}
      </KpiTile>
      <KpiTile
        label={t('metric.win_rate')}
        value={current.win_rate === null ? '\u2013' : formatPercent(current.win_rate)}
      >
        {leads > 0 && (
          <p className="text-redup">
            {t('kpi.of', { part: formatNumber(won), whole: formatNumber(leads) })}
          </p>
        )}
        {previous !== undefined && (
          <Comparison
            kind="rate"
            value={current.win_rate}
            before={previous.win_rate}
            comparable={comparable}
          />
        )}
        {closed !== null && (
          <p className="text-redup">{t('kpi.wonOfClosed', { rate: formatPercent(closed) })}</p>
        )}
      </KpiTile>
      <KpiTile
        main
        wide
        label={t('metric.revenue_idr')}
        value={formats.rupiah(current.revenue_idr)}
      >
        {/* Otherwise it reads as everything that was sold in this period. */}
        <p>{t('kpi.cameIn')}</p>
        {previous !== undefined && (
          <Comparison
            kind="rupiah"
            value={current.revenue_idr}
            before={previous.revenue_idr}
            comparable={comparable}
            onDark
          />
        )}
        {missing > 0 && <p>{t('kpi.withoutValue', { count: formatNumber(missing) })}</p>}
        <WonThen now={current.won_in_period} before={previous?.won_in_period} />
      </KpiTile>
    </KpiStrip>
  )
}
