import { formatDay, formatDays } from '../../lib/format'
import { t } from '../../lib/i18n'
import { isNarrowed, quarterIn, type Period, type Quarter } from '../../lib/quarters'

// Only the list of leads can be without one of the two days, or without both.
export type ShownPeriod = Partial<Period>

export const quarterName = ({ year, number }: Quarter) => t('period.quarter', { number, year })

export function daysText({ from, to }: ShownPeriod): string {
  if (from !== undefined) return formatDays(from, to ?? from)
  return to === undefined ? t('period.all') : t('period.until', { day: formatDay(to) })
}

// The quarter if all of its days so far are shown.
export function wholeQuarterIn({ from, to }: ShownPeriod, today: string): Quarter | undefined {
  if (from === undefined || to === undefined || isNarrowed({ from, to }, today)) return undefined
  return quarterIn({ from, to }, today)
}

export function periodName(period: ShownPeriod, today: string): string {
  const quarter = wholeQuarterIn(period, today)
  return quarter === undefined ? daysText(period) : quarterName(quarter)
}
