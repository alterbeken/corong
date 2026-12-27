import { KpiStrip, KpiTile } from '../../components/Kpi'
import { formatNumber, formatPercent } from '../../lib/format'
import { t } from '../../lib/i18n'
import { Comparison } from '../reports/Comparison'
import { alwaysComparable } from '../reports/metrics'
import type { CohortsReport } from '../reports/queries'
import { isCompared, sameWeeks, spans } from './weeks'

export function CohortFigures({ report }: { report: CohortsReport }) {
  const now = sameWeeks(report.current.cohorts)
  const before = isCompared(report) ? sameWeeks(report.previous?.cohorts ?? []) : undefined
  return (
    <KpiStrip three>
      {spans.map((days) => {
        const won = now.within(days)
        return (
          <KpiTile
            key={days}
            wide={days === 30}
            label={t('cohorts.wonWithin', { days })}
            value={won === null ? '\u2013' : formatPercent(won.share)}
          >
            {won !== null && (
              <>
                <p className="text-redup">
                  {t('kpi.of', { part: formatNumber(won.won), whole: formatNumber(now.leads) })}
                </p>
                {before !== undefined && (
                  <Comparison
                    kind="rate"
                    value={won.share}
                    before={before.within(days)?.share ?? null}
                    comparable={alwaysComparable}
                  />
                )}
              </>
            )}
          </KpiTile>
        )
      })}
    </KpiStrip>
  )
}
