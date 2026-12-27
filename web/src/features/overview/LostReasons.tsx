import { useQuery } from '@tanstack/react-query'
import { useId } from 'react'
import { Link } from 'react-router'

import { QueryFallback } from '../../components/QueryFallback'
import type { Api } from '../../lib/api/client'
import { formatNumber } from '../../lib/format'
import { t } from '../../lib/i18n'
import { reasonName, type LostFilter } from '../leads/lostReasons'
import { leadsPath } from '../reports/filters'
import { lostReasonsQuery } from '../reports/queries'
import { useReportFilters } from '../reports/useReportFilters'

// Neither of these says why, so they come after the others however many there are.
const last: LostFilter[] = ['other', 'none']

// Why the lost leads of the period were lost. Its numbers add up to those in the key above.
export function LostReasons({ api }: { api: Api }) {
  const { filters, today } = useReportFilters()
  const title = useId()
  const query = useQuery(lostReasonsQuery(api, filters))
  const reasons = query.data?.reasons.toSorted(
    (a, b) => last.indexOf(a.reason) - last.indexOf(b.reason) || b.leads - a.leads,
  )
  if (reasons?.length === 0) return null

  return (
    <div className="flex flex-col items-start gap-2 border-t border-garis pt-4">
      <h3 id={title} className="font-bold">
        {t('lost.title')}
      </h3>
      {reasons === undefined ? (
        <QueryFallback query={query} loading={t('lost.loading')} />
      ) : (
        <ul aria-labelledby={title} className="w-full max-w-sm">
          {reasons.map(({ reason, leads }) => {
            const name = reasonName(reason)
            const count = formatNumber(leads)
            return (
              <li
                key={reason}
                className="flex items-baseline justify-between gap-4 border-garis py-1.5 not-first:border-t max-md:items-center max-md:py-0"
              >
                <span>{name}</span>
                <Link
                  to={`${leadsPath(filters, 'lost', today)}&lost_reason=${reason}`}
                  aria-label={t('lost.open', { count, reason: name })}
                  className="inline-flex min-h-6 items-center rounded-titik font-semibold text-aksen tabular-nums underline underline-offset-2 hover:decoration-2 max-md:min-h-11"
                >
                  {count}
                </Link>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
