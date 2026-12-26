import { KpiTile } from '../../components/Kpi'
import { formatNumber, formatWait } from '../../lib/format'
import { t } from '../../lib/i18n'
import { Comparison } from '../reports/Comparison'
import { alwaysComparable } from '../reports/metrics'
import type { ResponseTime, ResponseTimeReport } from '../reports/queries'

const contactedShare = ({ not_contacted, leads }: ResponseTime) =>
  leads === 0 ? null : 1 - not_contacted / leads

// The median. Next to it is how many leads have no time at all, because a short one
// could hide them.
export function TypicalWait({ report: { current, previous } }: { report: ResponseTimeReport }) {
  const { leads, median_seconds: median, not_contacted: missing } = current
  return (
    <dl>
      <KpiTile
        main
        label={t('metric.median_seconds_to_contact')}
        value={median === null ? '\u2013' : formatWait(median)}
      >
        <p>
          {t('kpi.ofContacted', {
            contacted: formatNumber(leads - missing),
            missing: formatNumber(missing),
          })}
        </p>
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
