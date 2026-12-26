import { KpiStrip, KpiTile } from '../../components/Kpi'
import {
  formatAverage,
  formatHour,
  formatList,
  formatNumber,
  formatPercent,
  formatWeekday,
} from '../../lib/format'
import { t } from '../../lib/i18n'
import { Comparison } from '../reports/Comparison'
import type { Comparable } from '../reports/metrics'
import {
  busiestDays,
  busiestHours,
  fewestLeads,
  fullestParts,
  type Arrivals,
  type Busiest,
} from './arrivals'
import { partHours } from './partHours'

interface BusiestTileProps<Item> {
  label: string
  now: Busiest<Item> | undefined
  before: Busiest<Item> | undefined
  name: (item: Item) => string
  note: (leads: number) => string
  // Why there is none.
  none: string
}

function BusiestTile<Item>({ label, now, before, name, note, none }: BusiestTileProps<Item>) {
  const names = ({ items }: Busiest<Item>) => formatList(items.map(name))
  return (
    <KpiTile label={label} value={now === undefined ? '\u2013' : names(now)}>
      <p>{now === undefined ? none : note(now.leads)}</p>
      {before !== undefined && (
        <p className="text-redup">{t('kpi.before', { value: names(before) })}</p>
      )}
    </KpiTile>
  )
}

interface TimingFiguresProps {
  now: Arrivals
  before: Arrivals | undefined
  comparable: Comparable
}

export function TimingFigures({ now, before, comparable }: TimingFiguresProps) {
  const part = fullestParts(now)
  const tooFew = t('timing.tooFew', { count: fewestLeads })
  return (
    <KpiStrip>
      <KpiTile label={t('metric.leads')} value={formatNumber(now.total)}>
        {before !== undefined && (
          <Comparison
            kind="count"
            value={now.total}
            before={before.total}
            comparable={comparable}
          />
        )}
      </KpiTile>
      <BusiestTile
        label={t('timing.busiestDay')}
        now={busiestDays(now)}
        before={before && busiestDays(before)}
        name={(weekday) => formatWeekday(weekday, 'long')}
        note={(leads) => t('timing.average', { count: formatAverage(leads) })}
        none={now.total < fewestLeads ? tooFew : t('timing.noFullDay')}
      />
      <BusiestTile
        label={t('timing.fullestPart')}
        now={part}
        before={before && fullestParts(before)}
        name={({ name }) => t(`timing.part.${name}`)}
        note={(leads) =>
          t('timing.partShare', {
            hours: formatList((part?.items ?? []).map(partHours)),
            share: formatPercent(leads / now.total),
          })
        }
        none={tooFew}
      />
      <BusiestTile
        label={t('timing.busiestHour')}
        now={busiestHours(now)}
        before={before && busiestHours(before)}
        name={formatHour}
        note={(leads) => t('timing.shareOfLeads', { share: formatPercent(leads / now.total) })}
        none={tooFew}
      />
    </KpiStrip>
  )
}
