import { useIsFetching, useQueryClient, type Query } from '@tanstack/react-query'
import { useRef, useState } from 'react'

import { Button } from '../../components/Button'
import { filterBarClass } from '../../components/filterBarClass'
import type { Api } from '../../lib/api/client'
import { t } from '../../lib/i18n'
import { withFilter } from '../leads/filters'
import { focusPeriod } from '../period/focusPeriod'
import { PeriodPicker } from '../period/PeriodPicker'
import { UnusableDates } from '../period/UnusableDates'
import { MoreFilters } from '../reference/MoreFilters'
import { isFiltered, unusableDates, withoutFilters, withPeriod } from './filters'
import { useReportFilters } from './useReportFilters'

// For screen readers. The words about loading go away without a sound when the numbers
// are there. Only for numbers that were not there before, not when they are refreshed.
function LoadedNote() {
  // The years to pick from come with the oldest lead, and are no report.
  const isReport = ({ queryKey }: Query) => queryKey[1] !== 'oldest'
  const reports = { queryKey: ['leads'], type: 'active' } as const
  const loading =
    useIsFetching({
      ...reports,
      predicate: (query) => isReport(query) && query.state.status === 'pending',
    }) > 0
  const [hasLoaded, setHasLoaded] = useState(false)
  if (loading && !hasLoaded) setHasLoaded(true)
  // A failure says so itself.
  const failed = useQueryClient()
    .getQueryCache()
    .findAll({ ...reports, predicate: isReport })
    .some(({ state }) => state.status === 'error')
  return (
    <p role="status" className="sr-only">
      {hasLoaded && !loading && !failed && t('report.loaded')}
    </p>
  )
}

// Scopes everything below it. All of it lives in the address.
export function ReportFilterBar({ api }: { api: Api }) {
  const { filters, params, changeParams, today } = useReportFilters()
  const bar = useRef<HTMLDivElement>(null)
  const unusable = unusableDates(params, today)

  return (
    <div className="flex flex-col gap-3">
      <div ref={bar} role="search" aria-label={t('report.filter')} className={filterBarClass}>
        <PeriodPicker
          api={api}
          period={filters}
          today={today}
          onPick={(period) => {
            changeParams((current) => withPeriod(current, period))
          }}
        />
        <MoreFilters
          api={api}
          startOpen
          sourceId={filters.source_id}
          partnerId={filters.partner_id}
          onChange={(name, id) => {
            changeParams((current) => withFilter(current, name, id))
          }}
        >
          {isFiltered(params, today) && (
            <Button
              variant="secondary"
              onClick={() => {
                focusPeriod(bar.current)
                changeParams(withoutFilters)
              }}
            >
              {t('filter.clear')}
            </Button>
          )}
        </MoreFilters>
      </div>
      <LoadedNote />
      {unusable !== undefined && <UnusableDates reason={unusable} today={today} />}
    </div>
  )
}
