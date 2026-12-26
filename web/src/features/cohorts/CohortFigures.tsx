import { KpiStrip, KpiTile } from '../../components/Kpi'
import { formatNumber, formatPercent } from '../../lib/format'
import { t } from '../../lib/i18n'
import { Comparison } from '../reports/Comparison'
import { alwaysComparable, type Comparable } from '../reports/metrics'
import type { CohortsReport } from '../reports/queries'
import { leadsIn, sameWeeks, spans } from './weeks'

interface CohortFiguresProps {
  report: CohortsReport
  comparable: Comparable
}

export function CohortFigures({ report: { current, previous }, comparable }: CohortFiguresProps) {
  const now = sameWeeks(current.cohorts)
  const before = previous && sameWeeks(previous.cohorts)
  // Only weeks that had all their days are compared, so their age is no reason to wait.
  // The previous ones need all three figures too.
  const early = previous !== undefined && leadsIn(previous.cohorts) > 0 && before?.longest !== 30
  return (
    <div className="flex flex-col gap-3">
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
          const won = now.within(days)
          return (
            <KpiTile
              key={days}
              label={t('cohorts.wonWithin', { days })}
              value={won === null ? '\u2013' : formatPercent(won.share)}
            >
              {won === null ? (
                <p className="text-redup">{t('cohorts.noneOld', { days })}</p>
              ) : (
                <>
                  <p className="text-redup">{t('cohorts.won', { count: formatNumber(won.won) })}</p>
                  {early && <p className="text-redup">{t('kpi.early')}</p>}
                  {before !== undefined && !early && (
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
      {now.longest !== undefined && (
        <p className="max-w-prose text-label text-redup">
          {t('cohorts.basis', {
            leads: formatNumber(now.leads),
            weeks: formatNumber(now.weeks),
            days: now.longest,
          })}
        </p>
      )}
    </div>
  )
}
