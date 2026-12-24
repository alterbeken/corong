import { KpiStrip, KpiTile } from '../../components/Kpi'
import {
  formatDecimal,
  formatHour,
  formatList,
  formatNumber,
  formatPercent,
  formatWeekday,
} from '../../lib/format'
import { t } from '../../lib/i18n'
import { Comparison } from '../reports/Comparison'
import { busiestDays, busiestHours, fewestLeads, type Arrivals, type Busiest } from './arrivals'

interface BusiestTileProps<Item> {
  label: string
  now: Busiest<Item> | undefined
  before: Busiest<Item> | undefined
  name: (item: Item) => string
  note: (leads: number) => string
}

function BusiestTile<Item>({ label, now, before, name, note }: BusiestTileProps<Item>) {
  const names = ({ items }: Busiest<Item>) => formatList(items.map(name))
  return (
    <KpiTile label={label} value={now === undefined ? '\u2013' : names(now)}>
      <p>{now === undefined ? t('timing.tooFew', { count: fewestLeads }) : note(now.leads)}</p>
      {before !== undefined && (
        <p className="text-karbon">{t('kpi.before', { value: names(before) })}</p>
      )}
    </KpiTile>
  )
}

export function TimingFigures({ now, before }: { now: Arrivals; before: Arrivals | undefined }) {
  return (
    <KpiStrip>
      <KpiTile label={t('metric.leads')} value={formatNumber(now.total)}>
        {before !== undefined && (
          <Comparison kind="count" value={now.total} before={before.total} young={false} />
        )}
      </KpiTile>
      <BusiestTile
        label={t('timing.busiestDay')}
        now={busiestDays(now)}
        before={before && busiestDays(before)}
        name={(weekday) => formatWeekday(weekday, 'long')}
        note={(leads) => t('timing.average', { count: formatDecimal(leads) })}
      />
      <BusiestTile
        label={t('timing.busiestHour')}
        now={busiestHours(now)}
        before={before && busiestHours(before)}
        name={formatHour}
        note={(leads) => t('timing.shareOfLeads', { share: formatPercent(leads / now.total) })}
      />
    </KpiStrip>
  )
}
