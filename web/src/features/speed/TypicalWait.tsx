import { KpiTile } from '../../components/Kpi'
import { formatNumber, formatWait } from '../../lib/format'
import { t } from '../../lib/i18n'
import { Comparison } from '../reports/Comparison'
import type { ReportFilters } from '../reports/filters'
import { OpenCount } from '../reports/HeldUp'
import { alwaysComparable } from '../reports/metrics'
import type { ResponseTime, ResponseTimeReport } from '../reports/queries'

const contactedShare = ({ not_contacted, leads }: ResponseTime) =>
  leads === 0 ? null : 1 - not_contacted / leads

interface TypicalWaitProps {
  report: ResponseTimeReport
  filters: ReportFilters
  today: string
}

// The median. Next to it is how many leads have no time at all, because a short one could hide
// them. In the words of the first bar on the overview: who is lost waits for no answer any more.
export function TypicalWait({ report: { current, previous }, filters, today }: TypicalWaitProps) {
  const {
    leads,
    median_seconds: median,
    not_contacted: missing,
    lost_without_contact: lost,
  } = current
  return (
    <dl>
      <KpiTile
        main
        label={t('metric.median_seconds_to_contact')}
        value={median === null ? '\u2013' : formatWait(median)}
      >
        <p>{t('kpi.ofContacted', { contacted: formatNumber(leads - missing) })}</p>
        {missing > 0 && (
          <p>
            {t('funnel.notContacted')}:{' '}
            <OpenCount count={missing - lost} stage="new" filters={filters} today={today} onDark>
              {t('funnel.openCount', { count: formatNumber(missing - lost) })}
            </OpenCount>
            , {t('funnel.lostCount', { count: formatNumber(lost) })}
          </p>
        )}
        {previous !== undefined && (
          <Comparison
            kind="wait"
            value={median}
            before={previous.median_seconds}
            comparable={{
              ...alwaysComparable,
              contacted: { now: contactedShare(current), before: contactedShare(previous) },
            }}
            onDark
          />
        )}
      </KpiTile>
    </dl>
  )
}
