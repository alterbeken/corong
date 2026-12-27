import { addDays, daysFromTo, isDay } from '../../lib/calendar'
import {
  comparedFrom,
  lastingDates,
  untilToday,
  usualPeriod,
  type Period,
} from '../../lib/quarters'
import { mostlyOpen, type Group } from '../insights/rules'
import { isId } from '../leads/filters'
import type { Stage } from '../leads/stages'
import type { Comparable } from './metrics'

export type { Period }

// The names are those of the API and of the list of leads.
export interface ReportFilters extends Period {
  source_id?: string
  partner_id?: string
}

const names = ['from', 'to', 'source_id', 'partner_id'] as const

// The API refuses more.
export const maxDays = 731

export const previousPeriod = ({ from, to }: Period): Period => ({
  from: addDays(from, -daysFromTo(from, to)),
  to: addDays(from, -1),
})

export type PeriodProblem = 'missing' | 'backwards' | 'future' | 'tooLong'

export function periodProblem({ from, to }: Period, today: string): PeriodProblem | undefined {
  if (!isDay(from) || !isDay(to)) return 'missing'
  if (to < from) return 'backwards'
  if (to > today) return 'future'
  return daysFromTo(from, to) > maxDays ? 'tooLong' : undefined
}

// The period somebody asked for. The list of leads can also start on a day and have no
// end, which is today. Days to come are cut off: compared with days that are over, they
// would look like a drop.
function writtenPeriod(params: URLSearchParams, today: string): Period | undefined {
  const to = params.get('to') ?? ''
  const end = to === '' ? today : to
  const written = { from: params.get('from') ?? '', to: end }
  const asked = isDay(end) ? untilToday(written, today) : written
  return periodProblem(asked, today) === undefined ? asked : undefined
}

// Why the dates in the address are not the ones of the report, for example because the
// list of leads takes an end without a start. Undefined if they are, or if there are none.
export type Unusable = 'noStart' | 'tooLong' | 'other'

export function unusableDates(params: URLSearchParams, today: string): Unusable | undefined {
  const from = params.get('from') ?? ''
  const to = params.get('to') ?? ''
  if ((from === '' && to === '') || writtenPeriod(params, today) !== undefined) return undefined
  if (from === '') return 'noStart'
  const end = isDay(to) && to < today ? to : today
  return periodProblem({ from, to: end }, today) === 'tooLong' ? 'tooLong' : 'other'
}

// What the API would refuse is left out. Without a period in the address it is the usual
// quarter, on every page.
export function readReportFilters(params: URLSearchParams, today: string): ReportFilters {
  const filters: ReportFilters = writtenPeriod(params, today) ?? usualPeriod(today)
  for (const name of ['source_id', 'partner_id'] as const) {
    const id = params.get(name)
    if (id !== null && isId(id)) filters[name] = id
  }
  return filters
}

// Whether somebody set a filter. The usual period is none, also when it is written down.
export function isFiltered(params: URLSearchParams, today: string): boolean {
  const { from, to, source_id, partner_id } = readReportFilters(params, today)
  const usual = usualPeriod(today)
  return [source_id, partner_id].some(Boolean) || from !== usual.from || to !== usual.to
}

// Always written down, also when it is the usual one, so that the address still shows the
// same quarter when another one has become usual.
export function withPeriod(params: URLSearchParams, { from, to }: Period) {
  const next = new URLSearchParams(params)
  next.delete('period')
  next.set('from', from)
  next.set('to', to)
  return next
}

export function withoutFilters(params: URLSearchParams): URLSearchParams {
  const next = new URLSearchParams(params)
  for (const name of names) next.delete(name)
  return next
}

// From one report to the next the filters come along. Other parameters do not.
export function reportSearch(search: string): string {
  const current = new URLSearchParams(search)
  const kept = new URLSearchParams()
  for (const name of names) {
    const value = current.get(name)
    if (value !== null) kept.set(name, value)
  }
  return kept.size === 0 ? '' : `?${kept.toString()}`
}

// The menu leads to the list without the dates of the reports, so that it opens with every lead.
export function withoutDates(search: string): string {
  const params = new URLSearchParams(search)
  params.delete('from')
  params.delete('to')
  return reportSearch(params.toString())
}

// What the list of leads leaves behind for the reports. Without dates of its own it does not
// take away the ones they had.
export function reportSearchFromList(search: string, before: string): string {
  const [params, last] = [new URLSearchParams(search), new URLSearchParams(before)]
  if (!params.has('from') && !params.has('to')) {
    for (const name of ['from', 'to']) {
      const value = last.get(name)
      if (value !== null) params.set(name, value)
    }
  }
  return reportSearch(params.toString())
}

// The leads of a report that are in one stage now. Always with its dates, because the usual
// quarter is another one some day.
export const leadsPath = (
  { from, to, source_id, partner_id }: ReportFilters,
  stage: Stage,
  today: string,
): string => {
  const params = new URLSearchParams({ ...lastingDates({ from, to }, today), stage })
  if (source_id !== undefined) params.set('source_id', source_id)
  if (partner_id !== undefined) params.set('partner_id', partner_id)
  return `/prospek?${params.toString()}`
}

// Most leads have an outcome after a month. The day the period ends does not
// count, because leads came in until midnight.
export const isYoung = (period: Period, today: string) => comparedFrom(period) > today

// What to keep in mind when its figures are compared with the previous period. An older
// period can also be about leads that are mostly still open, which is known from its group.
export const comparableOf = (period: Period, today: string, group?: Group): Comparable => ({
  young: isYoung(period, today) || (group !== undefined && mostlyOpen(group)),
  unfinished: period.to >= today,
})

// Months from about a quarter on, because hundreds of days are only noise.
export const granularityOf = ({ from, to }: Period): 'day' | 'month' =>
  daysFromTo(from, to) <= 92 ? 'day' : 'month'
