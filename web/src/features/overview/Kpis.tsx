import { KpiTile } from '../../components/Kpi'
import { formatNumber, formatPercent } from '../../lib/format'
import { t } from '../../lib/i18n'
import { Comparison } from '../reports/Comparison'
import { formats, type Comparable } from '../reports/metrics'
import type { OverviewReport } from '../reports/queries'

interface KpisProps {
  report: OverviewReport
  comparable: Comparable
  // Leads that were lost without a contact. 0 while that is not known.
  lostUncontacted: number
}

const orDash = (value: number | null, format: (value: number) => string) =>
  value === null ? '\u2013' : format(value)

export function Kpis({ report: { current, previous }, comparable, lostUncontacted }: KpisProps) {
  const {
    leads,
    contacted,
    won,
    lost,
    closed_win_rate: closed,
    won_without_value: missing,
  } = current
  return (
    // Beside the funnel they are below each other. On phones the first two have a row
    // of their own, so no place stays empty.
    <dl className="grid grid-cols-2 gap-3 md:gap-3.5 xl:grid-cols-1">
      <KpiTile
        main
        wide
        label={t('metric.revenue_idr')}
        value={formats.rupiah(current.revenue_idr)}
      >
        <p>{t('kpi.revenueOf')}</p>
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
      </KpiTile>
      <KpiTile wide label={t('metric.win_rate')} value={orDash(current.win_rate, formats.rate)}>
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
          <p className="text-redup">
            {t('kpi.wonOfClosed', {
              rate: formatPercent(closed),
              won: formatNumber(won),
              closed: formatNumber(won + lost),
            })}
          </p>
        )}
      </KpiTile>
      <KpiTile label={t('metric.leads')} value={formatNumber(leads)}>
        {previous !== undefined && (
          <Comparison kind="count" value={leads} before={previous.leads} comparable={comparable} />
        )}
      </KpiTile>
      <KpiTile
        label={t('metric.median_seconds_to_contact')}
        value={orDash(current.median_seconds_to_contact, formats.wait)}
      >
        {leads > 0 && (
          <p className="text-redup">
            {t(lostUncontacted === 0 ? 'kpi.ofContacted' : 'kpi.ofContactedLost', {
              contacted: formatNumber(contacted),
              missing: formatNumber(leads - contacted),
              lost: formatNumber(lostUncontacted),
            })}
          </p>
        )}
        {previous !== undefined && (
          <Comparison
            kind="wait"
            value={current.median_seconds_to_contact}
            before={previous.median_seconds_to_contact}
            comparable={{
              ...comparable,
              contacted: { now: current.contacted_rate, before: previous.contacted_rate },
            }}
          />
        )}
      </KpiTile>
    </dl>
  )
}
