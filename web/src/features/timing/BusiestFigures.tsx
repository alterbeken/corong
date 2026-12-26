import {
  formatAverage,
  formatHour,
  formatList,
  formatNumber,
  formatPercent,
  formatWeekday,
} from '../../lib/format'
import { t } from '../../lib/i18n'
import { busiestDays, busiestHours, fewestLeads, type Arrivals, type Busiest } from './arrivals'

interface BusiestBoxProps<Item> {
  label: string
  busiest: Busiest<Item> | undefined
  name: (item: Item) => string
  note: (leads: number) => string
  // For more of them than anybody wants to read.
  many: { name: string; note: (count: number, leads: number) => string }
  // Why there is none.
  none: string
}

const mostNamed = 3

function BusiestBox<Item>({ label, busiest, name, note, many, none }: BusiestBoxProps<Item>) {
  let value = '\u2013'
  let text = none
  if (busiest !== undefined) {
    const { items, leads } = busiest
    const tooMany = items.length > mostNamed
    value = tooMany ? many.name : formatList(items.map(name))
    text = tooMany ? many.note(items.length, leads) : note(leads)
  }
  return (
    <div className="min-w-0 rounded-unsur bg-latar px-4 py-3">
      <dt className="text-label text-redup">{label}</dt>
      <dd className="text-title tabular-nums">{value}</dd>
      <dd className="text-label text-sekunder">{text}</dd>
    </div>
  )
}

export function BusiestFigures({ arrivals }: { arrivals: Arrivals }) {
  const { total } = arrivals
  const tooFew = t('timing.tooFew', { count: fewestLeads })
  return (
    <dl className="grid max-w-4xl grid-cols-2 gap-3">
      <BusiestBox
        label={t('timing.busiestDay')}
        busiest={busiestDays(arrivals)}
        name={(weekday) => formatWeekday(weekday, 'long')}
        note={(leads) => t('timing.average', { count: formatAverage(leads) })}
        many={{
          name: t('timing.manyDays'),
          note: (count, leads) =>
            t('timing.manyDaysNote', { count, average: formatAverage(leads) }),
        }}
        none={total < fewestLeads ? tooFew : t('timing.noFullDay')}
      />
      <BusiestBox
        label={t('timing.busiestHour')}
        busiest={busiestHours(arrivals)}
        name={formatHour}
        note={(leads) => t('timing.shareOfLeads', { share: formatPercent(leads / total) })}
        many={{
          name: t('timing.manyHours'),
          note: (count, leads) =>
            t('timing.manyHoursNote', {
              count: formatNumber(count),
              share: formatPercent(leads / total),
            }),
        }}
        none={tooFew}
      />
    </dl>
  )
}
