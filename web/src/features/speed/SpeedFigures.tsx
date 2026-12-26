import { KpiStrip, KpiTile } from '../../components/Kpi'
import { formatNumber, formatPercent } from '../../lib/format'
import { t } from '../../lib/i18n'
import { Comparison } from '../reports/Comparison'
import { formats, type Comparable, type Kind } from '../reports/metrics'
import type { ResponseTime, ResponseTimeReport } from '../reports/queries'

// A percentage only when it can be compared with the one of this period.
function notContactedBefore({ not_contacted: count, leads }: ResponseTime, young: boolean) {
  const share = young || leads === 0 ? '' : ` (${formatPercent(count / leads)})`
  return formatNumber(count) + share
}

interface SpeedFiguresProps {
  report: ResponseTimeReport
  comparable: Comparable
}

const contactedShare = ({ not_contacted, leads }: ResponseTime) =>
  leads === 0 ? null : 1 - not_contacted / leads

export function SpeedFigures({ report, comparable }: SpeedFiguresProps) {
  const { current, previous } = report
  const contacted = {
    now: contactedShare(current),
    before: previous === undefined ? null : contactedShare(previous),
  }

  const tile = (label: string, kind: Kind, value: number | null, before?: number | null) => (
    <KpiTile label={label} value={value === null ? '\u2013' : formats[kind](value)}>
      {kind === 'wait' && (
        <p className="text-redup">
          {t('kpi.ofContacted', {
            contacted: formatNumber(current.leads - current.not_contacted),
            missing: formatNumber(current.not_contacted),
          })}
        </p>
      )}
      {before !== undefined && (
        <Comparison
          kind={kind}
          value={value}
          before={before}
          comparable={{ ...comparable, contacted }}
        />
      )}
    </KpiTile>
  )

  return (
    <KpiStrip>
      {tile(t('metric.leads'), 'count', current.leads, previous?.leads)}
      <KpiTile label={t('speed.notContacted')} value={formatNumber(current.not_contacted)}>
        <p>
          {t('speed.shareOfLeads', {
            share: formatPercent(current.not_contacted / current.leads),
          })}
        </p>
        <p className="text-redup">{t('speed.withLost')}</p>
        {previous !== undefined && (
          <p className="text-redup">
            {t('kpi.before', { value: notContactedBefore(previous, comparable.young) })}
          </p>
        )}
      </KpiTile>
      {tile(
        t('metric.median_seconds_to_contact'),
        'wait',
        current.median_seconds,
        previous?.median_seconds,
      )}
      {tile(t('speed.p90'), 'wait', current.p90_seconds, previous?.p90_seconds)}
    </KpiStrip>
  )
}
