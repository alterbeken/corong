import { Change } from '../../components/Change'
import { KpiStrip, KpiTile } from '../../components/Kpi'
import { formatNumber } from '../../lib/format'
import { t, type MessageKey } from '../../lib/i18n'
import { difference, formats, type Kind } from '../reports/metrics'
import type { Overview, OverviewReport } from '../reports/queries'

interface Figure {
  label: MessageKey
  kind: Kind
  value: (overview: Overview) => number | null
  // What the figure is made of, or what is missing from it.
  note?: (overview: Overview) => string | undefined
}

const of = (part: number, whole: number) =>
  whole === 0 ? undefined : t('kpi.of', { part: formatNumber(part), whole: formatNumber(whole) })

const figures: Figure[] = [
  { label: 'metric.leads', kind: 'count', value: ({ leads }) => leads },
  {
    label: 'metric.contacted_rate',
    kind: 'rate',
    value: (overview) => overview.contacted_rate,
    note: ({ contacted, leads }) => of(contacted, leads),
  },
  {
    label: 'metric.qualified_rate',
    kind: 'rate',
    value: (overview) => overview.qualified_rate,
    note: ({ qualified, leads }) => of(qualified, leads),
  },
  {
    label: 'metric.win_rate',
    kind: 'rate',
    value: (overview) => overview.win_rate,
    note: ({ won, leads }) => of(won, leads),
  },
  {
    label: 'metric.closed_win_rate',
    kind: 'rate',
    value: (overview) => overview.closed_win_rate,
    note: ({ won, lost }) => of(won, won + lost),
  },
  {
    label: 'metric.revenue_idr',
    kind: 'rupiah',
    value: (overview) => overview.revenue_idr,
    note: ({ won_without_value: missing }) =>
      missing === 0 ? undefined : t('kpi.withoutValue', { count: formatNumber(missing) }),
  },
  {
    label: 'metric.median_seconds_to_contact',
    kind: 'wait',
    value: (overview) => overview.median_seconds_to_contact,
  },
]

interface KpisProps {
  report: OverviewReport
  young: boolean
}

function Comparison({ figure, report, young }: KpisProps & { figure: Figure }) {
  if (report.previous === undefined) return null
  const { kind, value } = figure
  const before = value(report.previous)
  if (before === null) return <p className="text-karbon">{t('kpi.nothingBefore')}</p>
  const change = difference(kind, value(report.current), before, young)
  const from = formats[kind](before)
  if (change === undefined) {
    return <p className="text-karbon">{t('kpi.before', { value: from })}</p>
  }
  return (
    <p>
      <Change value={change.text} direction={change.direction} /> {t('kpi.from', { value: from })}
    </p>
  )
}

export function Kpis({ report, young }: KpisProps) {
  return (
    <KpiStrip>
      {figures.map((figure) => {
        const value = figure.value(report.current)
        const note = figure.note?.(report.current)
        return (
          <KpiTile
            key={figure.label}
            label={t(figure.label)}
            value={value === null ? '\u2013' : formats[figure.kind](value)}
          >
            <Comparison figure={figure} report={report} young={young} />
            {note !== undefined && <p className="text-karbon">{note}</p>}
          </KpiTile>
        )
      })}
    </KpiStrip>
  )
}
