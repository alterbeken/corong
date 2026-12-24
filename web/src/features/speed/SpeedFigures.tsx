import { KpiStrip, KpiTile } from '../../components/Kpi'
import { formatNumber, formatPercent } from '../../lib/format'
import { t } from '../../lib/i18n'
import { Comparison } from '../reports/Comparison'
import { formats, type Kind } from '../reports/metrics'
import type { ResponseTime, ResponseTimeReport } from '../reports/queries'

const share = ({ not_contacted, leads }: ResponseTime) =>
  leads === 0 ? '' : ` (${formatPercent(not_contacted / leads)})`

export function SpeedFigures({ report, young }: { report: ResponseTimeReport; young: boolean }) {
  const { current, previous } = report

  const tile = (label: string, kind: Kind, value: number | null, before?: number | null) => (
    <KpiTile label={label} value={value === null ? '\u2013' : formats[kind](value)}>
      {before !== undefined && (
        <Comparison kind={kind} value={value} before={before} young={young} />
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
        {previous !== undefined && (
          <p className="text-karbon">
            {t('kpi.before', { value: formatNumber(previous.not_contacted) + share(previous) })}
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
