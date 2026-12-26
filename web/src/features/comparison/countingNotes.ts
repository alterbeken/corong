import { t } from '../../lib/i18n'
import { fewestLeads } from '../insights/rules'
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
  { term: t('notes.few', { count: fewestLeads }), about: t('notes.fewAbout') },
  { term: t('sources.mostlyOpenTerm'), about: t('notes.mostlyOpenAbout') },
  { term: t('metric.median_seconds_to_contact'), about: t('notes.median') },
  { term: t('insights.title'), about: t('notes.cause') },
  { term: t('comparison.pick'), about: t('notes.pickAbout') },
]
