import { useLocation, useSearchParams } from 'react-router'

import { useMe } from '../../app/useMe'
import { todayIn } from '../../lib/calendar'
import { readReportFilters, usualDays } from './filters'

export function useReportFilters() {
  const { organization } = useMe()
  const { pathname } = useLocation()
  const [params, setParams] = useSearchParams()
  const today = todayIn(organization.timezone)
  // Same page, same place: without the second option the router scrolls to the top.
  const changeParams = (change: (current: URLSearchParams) => URLSearchParams) => {
    setParams(change, { replace: true, preventScrollReset: true })
  }
  const filters = readReportFilters(params, today, usualDays(pathname))
  return { filters, params, changeParams, today }
}
