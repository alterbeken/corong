import { formatNumber } from '../../lib/format'
import { t } from '../../lib/i18n'
import type { CountingNote } from '../reports/CountingNotes'
import type { Period } from '../reports/filters'
import { comparedWith } from '../reports/notes'
import type { CohortsReport } from '../reports/queries'
import { isCompared, sameWeeks } from './weeks'

export function countingNotes(period: Period, report: CohortsReport): CountingNote[] {
  const { leads, longest, weeks } = sameWeeks(report.current.cohorts)
  const basis =
    longest === undefined
      ? ''
      : ` ${t('cohorts.basis', {
          leads: formatNumber(leads),
          weeks: formatNumber(weeks),
          days: longest,
        })}`
  return [
    ...(isCompared(report) ? [comparedWith(period, undefined)] : []),
    { term: t('cohorts.figures'), about: t('cohorts.figuresAbout') + basis },
    { term: t('cohorts.empty'), about: t('cohorts.emptyAbout') },
    { term: t('cohorts.ends'), about: t('cohorts.endsAbout') },
  ]
}
