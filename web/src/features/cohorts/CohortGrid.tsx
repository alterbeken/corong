import { formatNumber, formatPercent, formatShortDay } from '../../lib/format'
import { t } from '../../lib/i18n'
import type { Cohort } from '../reports/queries'
import { spans, wonWithin, type Won } from './weeks'

function WonCell({ won, highest }: { won: Won; highest: number }) {
  if (won.state === 'none') return <>{'\u2013'}</>
  // A dashed line instead of a bar: not measured yet, which is not 0%.
  if (won.state === 'young') {
    return (
      <>
        <span aria-hidden="true" className="mt-1.5 mb-1 block border-t border-dashed border-tepi" />
        <span className="block text-label text-redup">
          {t('cohorts.ready', { day: formatShortDay(won.ready) })}
        </span>
      </>
    )
  }
  return (
    <>
      <span aria-hidden="true" className="mb-1 block h-2.5 rounded-titik bg-latar">
        <span
          className="block h-full rounded-titik bg-aksen"
          style={{ width: `${String(highest === 0 ? 0 : (won.share / highest) * 100)}%` }}
        />
      </span>
      {formatPercent(won.share)}
    </>
  )
}

interface CohortGridProps {
  weeks: Cohort[]
  weekLabel: (week: Cohort) => string
}

// One row per week, the oldest first, so the weeks that are too young are the steps
// at the bottom right.
export function CohortGrid({ weeks, weekLabel }: CohortGridProps) {
  const highest = Math.max(
    0,
    ...weeks.flatMap((week) =>
      spans.map((span) => {
        const won = wonWithin(week, span)
        return won.state === 'old' ? won.share : 0
      }),
    ),
  )
  return (
    <table className="w-full max-w-4xl table-fixed border-collapse tabular-nums">
      <caption className="sr-only">{t('cohorts.tableCaption')}</caption>
      <colgroup>
        <col className="w-1/3 sm:w-1/4" />
      </colgroup>
      <thead className="text-label text-redup">
        <tr>
          <th scope="col" className="py-1 pr-2 text-left align-bottom font-normal">
            {t('cohorts.week')}
          </th>
          {spans.map((days) => (
            <th key={days} scope="col" className="py-1 pl-3 text-left align-bottom font-normal">
              {t('cohorts.wonWithin', { days })}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {weeks.map((week) => (
          <tr key={week.start} className="border-t border-garis">
            <th scope="row" className="py-1.5 pr-2 text-left align-top font-normal">
              <span className="font-semibold">{weekLabel(week)}</span>{' '}
              <span className="block text-label">
                {t('cohorts.leads', { count: formatNumber(week.leads) })}
              </span>
            </th>
            {spans.map((span) => (
              <td key={span} className="py-1.5 pl-3 align-top">
                <WonCell won={wonWithin(week, span)} highest={highest} />
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  )
}
