import { t } from '../../lib/i18n'
import type { CountingNote } from '../reports/CountingNotes'
import type { Period } from '../reports/filters'
import { comparedWith } from '../reports/notes'

export const countingNotes = (
  period: Period,
  today: string,
  since: string | undefined,
): CountingNote[] => [
  comparedWith(period, since),
  { term: t('metric.median_seconds_to_contact'), about: t('notes.median') },
  { term: t('notes.clickTime'), about: t('notes.clickTimeAbout') },
  { term: t('speed.winRate'), about: t('notes.waitGroups') },
  {
    term: t('timing.busiestDay'),
    about: t('notes.busiestDay') + (period.to === today ? ` ${t('notes.busiestDayToday')}` : ''),
  },
  { term: t('timing.part'), about: t('notes.parts') },
  { term: t('notes.hours'), about: t('notes.hoursAbout') },
]
