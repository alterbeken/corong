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
  // For more of them than anybody wants to read.
  many?: { name: string; note: (count: number, leads: number) => string }
  // Why there is none.
  none: string
}

const mostNamed = 3

function BusiestTile<Item>({ label, now, before, name, note, many, none }: BusiestTileProps<Item>) {
  const tooMany = ({ items }: Busiest<Item>) => (items.length > mostNamed ? many : undefined)
  const names = (busiest: Busiest<Item>) =>
    tooMany(busiest)?.name ?? formatList(busiest.items.map(name))
  return (
    <KpiTile label={label} value={now === undefined ? '\u2013' : names(now)}>
      <p>
        {now === undefined
          ? none
          : (tooMany(now)?.note(now.items.length, now.leads) ?? note(now.leads))}
      </p>
      {before !== undefined && (
        <p className="text-redup">
          {t('kpi.before', { value: tooMany(before)?.name.toLowerCase() ?? names(before) })}
        </p>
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
        many={{
          name: t('timing.manyDays'),
          note: (count, leads) =>
            t('timing.manyDaysNote', { count, average: formatAverage(leads) }),
        }}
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
        many={{
          name: t('timing.manyHours'),
          note: (count, leads) =>
            t('timing.manyHoursNote', { count, share: formatPercent(leads / now.total) }),
        }}
        none={tooFew}
      />
    </KpiStrip>
  )
}
