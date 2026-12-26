import { addDays, daysFromTo, isDay } from '../../lib/calendar'
import { mostlyOpen, type Group } from '../insights/rules'
import { isId } from '../leads/filters'
import type { Stage } from '../leads/stages'
import type { Comparable } from './metrics'

export interface Period {
  from: string
  to: string
}

// The names are those of the API and of the list of leads.
export interface ReportFilters extends Period {
  source_id?: string
  partner_id?: string
}

const names = ['from', 'to', 'source_id', 'partner_id'] as const

export const presets = [7, 30, 90, 365] as const
export const defaultDays = 30
// The page about who was won within 30 days only knows that of leads that are older.
export const usualDays = (path: string): number => (path === '/kohort' ? 90 : defaultDays)
// The API refuses more.
export const maxDays = 731

export const lastDays = (days: number, today: string): Period => ({
  from: addDays(today, 1 - days),
  to: today,
})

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
  const end = params.get('to') ?? today
  const asked = { from: params.get('from') ?? '', to: isDay(end) && end > today ? today : end }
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

// What the API would refuse is left out. Without a period in the address it is the
// usual one of the page.
export function readReportFilters(
  params: URLSearchParams,
  today: string,
  days = defaultDays,
): ReportFilters {
  const filters: ReportFilters = writtenPeriod(params, today) ?? lastDays(days, today)
  for (const name of ['source_id', 'partner_id'] as const) {
    const id = params.get(name)
    if (id !== null && isId(id)) filters[name] = id
  }
  return filters
}

// How many filters somebody set. A period counts once.
export function activeFilters(params: URLSearchParams, today: string): number {
  const { source_id, partner_id } = readReportFilters(params, today)
  return [writtenPeriod(params, today), source_id, partner_id].filter((one) => one !== undefined)
    .length
}

// Always written down, also when it is the usual one: the next page may have another
// usual period, and what somebody picked has to come along.
export function withPeriod(params: URLSearchParams, { from, to }: Period) {
  const next = new URLSearchParams(params)
  next.set('from', from)
  next.set('to', to)
  return next
}

export function withoutFilters(params: URLSearchParams): URLSearchParams {
  const next = new URLSearchParams(params)
  for (const name of names) next.delete(name)
  return next
}

// From one report to the next, and to the list of leads, the filters come along. Other
// parameters do not.
export function reportSearch(search: string): string {
  const current = new URLSearchParams(search)
  const kept = new URLSearchParams()
  for (const name of names) {
    const value = current.get(name)
    if (value !== null) kept.set(name, value)
  }
  return kept.size === 0 ? '' : `?${kept.toString()}`
}

// The leads a report is about, or those that are in one stage now. Always with its dates,
// because the list has no usual period.
export const leadsPath = (
  { from, to, source_id, partner_id }: ReportFilters,
  stage?: Stage,
): string => {
  const params = new URLSearchParams({ from, to })
  if (stage !== undefined) params.set('stage', stage)
  if (source_id !== undefined) params.set('source_id', source_id)
  if (partner_id !== undefined) params.set('partner_id', partner_id)
  return `/prospek?${params.toString()}`
}

// Most leads have an outcome after a month. The day the period ends does not
// count, because leads came in until midnight.
export const isYoung = ({ to }: Period, today: string) => addDays(to, 30) >= today

// What to keep in mind when its figures are compared with the previous period. An older
// period can also be about leads that are mostly still open, which is known from its group.
export const comparableOf = (period: Period, today: string, group?: Group): Comparable => ({
  young: isYoung(period, today) || (group !== undefined && mostlyOpen(group)),
  unfinished: period.to >= today,
})

// Months from about a quarter on, because hundreds of days are only noise.
export const granularityOf = ({ from, to }: Period): 'day' | 'month' =>
  daysFromTo(from, to) <= 92 ? 'day' : 'month'
