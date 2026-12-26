import { KpiStrip, KpiTile } from '../../components/Kpi'
import { formatNumber, formatPercent } from '../../lib/format'
import { t } from '../../lib/i18n'
import { Comparison } from '../reports/Comparison'
import { alwaysComparable, type Comparable } from '../reports/metrics'
import type { CohortsReport } from '../reports/queries'
import { leadsIn, matured, spans } from './weeks'

interface CohortFiguresProps {
  report: CohortsReport
  comparable: Comparable
}

export function CohortFigures({ report: { current, previous }, comparable }: CohortFiguresProps) {
  return (
    <KpiStrip>
      <KpiTile label={t('metric.leads')} value={formatNumber(leadsIn(current.cohorts))}>
        {previous !== undefined && (
          <Comparison
            kind="count"
            value={leadsIn(current.cohorts)}
            before={leadsIn(previous.cohorts)}
            comparable={comparable}
          />
        )}
      </KpiTile>
      {spans.map((days) => {
        const { share, won, leads, weeks } = matured(current.cohorts, days)
        return (
          <KpiTile
            key={days}
            label={t('cohorts.wonWithin', { days })}
            value={share === null ? '\u2013' : formatPercent(share)}
          >
            {previous !== undefined && (
              <Comparison
                kind="rate"
                value={share}
                before={matured(previous.cohorts, days).share}
                // Only weeks that had all their days are in it, also now.
                comparable={alwaysComparable}
              />
            )}
            <p className="text-redup">
              {share === null
                ? t('cohorts.noneOld', { days })
                : t('cohorts.of', {
                    won: formatNumber(won),
                    leads: formatNumber(leads),
                    weeks: formatNumber(weeks),
                  })}
            </p>
          </KpiTile>
        )
      })}
    </KpiStrip>
  )
}
