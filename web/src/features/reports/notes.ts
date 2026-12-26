import { formatNumber } from '../../lib/format'
import { t } from '../../lib/i18n'
import { mostlyOpen, openOf, type Group } from '../insights/rules'
import { isYoung, type Period } from './filters'

const endOf = ({ to }: Period, today: string) =>
  t(to >= today ? 'report.endsToday' : 'report.endsLately')

const sentences = (parts: (string | undefined)[]) =>
  parts.filter((part) => part !== undefined).join(' ')

// How many leads can still change the figures. Nothing about it when there are none, or
// when the number is not there yet.
const stillOpen = (key: 'report.stillOpen' | 'funnel.stillOpen', open: number | undefined) =>
  open === undefined || open === 0 ? undefined : t(key, { open: formatNumber(open) })

// For a young period: why its rates and revenue are not compared.
export const youngNote = (period: Period, today: string, open?: number) =>
  sentences([
    t('report.openNote'),
    t('report.young', { ends: endOf(period, today) }),
    stillOpen('report.stillOpen', open),
  ])

// The same for all leads of any period.
export function comparisonNote(period: Period, today: string, group: Group): string {
  if (isYoung(period, today)) return youngNote(period, today, openOf(group))
  if (!mostlyOpen(group)) return t('report.openNote')
  const numbers = { open: formatNumber(openOf(group)), leads: formatNumber(group.leads) }
  return sentences([t('report.openNote'), t('report.mostlyOpen', numbers)])
}

// Why the funnel of a young period stands alone.
export const youngFunnelNote = (period: Period, today: string, open: number) =>
  sentences([
    t('funnel.early', { ends: endOf(period, today) }),
    stillOpen('funnel.stillOpen', open),
  ])
