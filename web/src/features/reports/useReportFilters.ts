import { useSearchParams } from 'react-router'

import { useMe } from '../../app/useMe'
import { todayIn } from '../../lib/calendar'
import { readReportFilters } from './filters'

export function useReportFilters() {
  const { organization } = useMe()
  const [params, setParams] = useSearchParams()
  const today = todayIn(organization.timezone)
  return { filters: readReportFilters(params, today), params, setParams, today }
}
