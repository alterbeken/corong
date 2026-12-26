import { t } from '../../lib/i18n'
import type { CountingNote } from '../reports/CountingNotes'
import type { Period } from '../reports/filters'
import { comparisonNotes, type Compared } from '../reports/notes'

export const countingNotes = (
  period: Period,
  today: string,
  compared: Compared,
): CountingNote[] => [
  ...comparisonNotes(period, today, compared),
  { term: t('metric.win_rate'), about: t('notes.winRate') },
  { term: t('metric.revenue_idr'), about: t('notes.revenue') },
  { term: t('notes.mostlyOpen'), about: t('notes.mostlyOpenAbout') },
  { term: t('notes.rows'), about: t('notes.rowsAbout') },
  { term: t('notes.pick'), about: t('notes.pickAbout') },
]
