import { useIsFetching, useQueryClient, type Query } from '@tanstack/react-query'
import { useRef, useState, type ReactNode } from 'react'

import { Button } from '../../components/Button'
import { filterBarClass } from '../../components/filterBarClass'
import type { Api } from '../../lib/api/client'
import { t } from '../../lib/i18n'
import { ActiveFilters } from '../leads/ActiveFilters'
import { withFilter } from '../leads/filters'
import { focusPeriod } from '../period/focusPeriod'
import { PeriodPicker } from '../period/PeriodPicker'
import { UnusableDates } from '../period/UnusableDates'
import { MoreFilters } from '../reference/MoreFilters'
import { isFiltered, readReportFilters, unusableDates, withoutFilters, withPeriod } from './filters'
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

interface ReportFilterBarProps {
  api: Api
  // Where the source and the partner are picked in the tables of the page.
  periodOnly?: boolean
  // The sentence of the page, if it has one.
  children?: ReactNode
}

// Scopes everything below it. All of it lives in the address.
export function ReportFilterBar({ api, periodOnly = false, children }: ReportFilterBarProps) {
  const { filters, params, changeParams, today } = useReportFilters()
  const { source_id, partner_id } = filters
  const bar = useRef<HTMLDivElement>(null)
  const active = useRef<HTMLDivElement>(null)
  const unusable = unusableDates(params, today)

  const isNarrowed = source_id !== undefined || partner_id !== undefined

  // The button that was clicked is about to disappear, and with the last chip its group.
  const drop = (change: (current: URLSearchParams) => URLSearchParams) => {
    changeParams(change)
    const next = readReportFilters(change(params), today)
    if (next.source_id !== undefined || next.partner_id !== undefined) active.current?.focus()
    else focusPeriod(bar.current)
  }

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
        {!periodOnly && (
          <MoreFilters
            api={api}
            sourceId={source_id}
            partnerId={partner_id}
            onChange={(name, id) => {
              changeParams((current) => withFilter(current, name, id))
            }}
          />
        )}
        {/* The control for the period shows it, so there is no chip to put this next to. */}
        {!isNarrowed && isFiltered(params, today) && (
          <Button
            variant="secondary"
            onClick={() => {
              drop(withoutFilters)
            }}
          >
            {t('filter.clear')}
          </Button>
        )}
      </div>
      <LoadedNote />
      {unusable !== undefined && <UnusableDates reason={unusable} today={today} />}
      {children}
      {isNarrowed && (
        <ActiveFilters
          ref={active}
          api={api}
          filters={{ source_id, partner_id }}
          onRemove={(name) => {
            drop((current) => withFilter(current, name, ''))
          }}
          onClear={() => {
            drop(withoutFilters)
          }}
        />
      )}
    </div>
  )
}
