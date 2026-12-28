import { t } from '../../lib/i18n'
import { fewestLeads } from '../insights/rules'
import type { CountingNote } from '../reports/CountingNotes'
import { granularityOf, isYoung, type Period } from '../reports/filters'
import { comparisonNotes, type Compared } from '../reports/notes'

const sentences = (...parts: (string | false)[]) => parts.filter(Boolean).join(' ')

export const countingNotes = (
  period: Period,
  today: string,
  compared: Compared,
): CountingNote[] => [
  ...comparisonNotes(period, today, compared),
  { term: t('metric.win_rate'), about: t('notes.winRate') },
  { term: t('metric.revenue_idr'), about: t('notes.revenue') },
  { term: t('notes.wonInPeriod'), about: t('notes.wonInPeriodAbout') },
  { term: t('funnel.notContacted'), about: t('notes.notContacted') },
  { term: t('notes.skipped'), about: t('notes.skippedAbout') },
  { term: t('notes.leak'), about: t('notes.leakAbout', { count: fewestLeads }) },
  { term: t('lost.title'), about: t('notes.lostReasons') },
  { term: t('insights.title'), about: t('notes.insights', { count: fewestLeads }) },
  {
    term: t('notes.trend'),
    about: sentences(
      t('notes.trendAbout'),
      granularityOf(period) === 'month' && t('notes.trendMonths'),
      isYoung(period, today) && t('notes.trendRecent'),
    ),
  },
]

export const stageNotes: CountingNote[] = (
  ['new', 'contacted', 'qualified', 'proposal', 'won', 'lost'] as const
).map((stage) => ({ term: t(`stage.${stage}`), about: t(`stage.${stage}.about`) }))
