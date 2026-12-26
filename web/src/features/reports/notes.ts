import { daysFromTo } from '../../lib/calendar'
import { formatDay, formatDays } from '../../lib/format'
import { t } from '../../lib/i18n'
import { comparedFrom, datesOf, isNarrowed, quarterIn } from '../../lib/quarters'
import type { Group } from '../insights/rules'
import type { CountingNote } from './CountingNotes'
import { comparableOf, isYoung, previousPeriod, type Period } from './filters'

// All leads of a report, and those of the period before. Undefined while they are not known.
export interface Compared {
  now: Group | undefined
  before: Pick<Group, 'leads'> | undefined
}

// Whether the win rate and the revenue of a report have to wait before they are compared.
// Without leads in both periods there is nothing to wait for.
export const isTooEarly = (period: Period, today: string, { now, before }: Compared) =>
  now !== undefined &&
  before !== undefined &&
  now.leads > 0 &&
  before.leads > 0 &&
  comparableOf(period, today, now).young

// The day of a quarter that is still running is counted from its last day. From today it
// would be another one every morning.
function firstCompared(period: Period, today: string): string {
  const quarter = quarterIn(period, today)
  return comparedFrom(
    quarter === undefined || isNarrowed(period, today) ? period : datesOf(quarter),
  )
}

export function comparedWith(period: Period): CountingNote {
  const before = previousPeriod(period)
  return {
    term: t('notes.before'),
    about: t('notes.beforeAbout', {
      dates: formatDays(before.from, before.to),
      days: daysFromTo(before.from, before.to),
    }),
  }
}

// What a report is compared with, and what its changes wait for if they do.
export function comparisonNotes(period: Period, today: string, compared: Compared): CountingNote[] {
  if (!isTooEarly(period, today, compared)) return [comparedWith(period)]
  return [
    comparedWith(period),
    {
      term: t('notes.wait'),
      about: isYoung(period, today)
        ? t('notes.waitUntil', { day: formatDay(firstCompared(period, today)) })
        : t('notes.waitOpen'),
    },
  ]
}
