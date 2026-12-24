import { addDays, daysFromTo, isDay } from '../../lib/calendar'
import { isId } from '../leads/filters'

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

// What the API would refuse is left out. Half a period says nothing about how
// long it should be, so then it is the usual one. Days to come are cut off:
// compared with days that are over, they would look like a drop.
export function readReportFilters(params: URLSearchParams, today: string): ReportFilters {
  const end = params.get('to') ?? ''
  const asked = { from: params.get('from') ?? '', to: isDay(end) && end > today ? today : end }
  const filters: ReportFilters =
    periodProblem(asked, today) === undefined ? asked : lastDays(defaultDays, today)
  for (const name of ['source_id', 'partner_id'] as const) {
    const id = params.get(name)
    if (id !== null && isId(id)) filters[name] = id
  }
  return filters
}

// The usual period is not written down, so its address stays true tomorrow.
export function withPeriod(params: URLSearchParams, period: Period, today: string) {
  const next = new URLSearchParams(params)
  const usual = lastDays(defaultDays, today)
  if (period.from === usual.from && period.to === usual.to) {
    next.delete('from')
    next.delete('to')
  } else {
    next.set('from', period.from)
    next.set('to', period.to)
  }
  return next
}

export function withoutFilters(params: URLSearchParams): URLSearchParams {
  const next = new URLSearchParams(params)
  for (const name of names) next.delete(name)
  return next
}

// From one report to the next the filters come along, other parameters do not.
export function reportSearch(search: string): string {
  const current = new URLSearchParams(search)
  const kept = new URLSearchParams()
  for (const name of names) {
    const value = current.get(name)
    if (value !== null) kept.set(name, value)
  }
  return kept.size === 0 ? '' : `?${kept.toString()}`
}

// The leads a report is about. Always with its dates, because the list has no
// usual period.
export const leadsPath = ({ from, to, source_id, partner_id }: ReportFilters): string => {
  const params = new URLSearchParams({ from, to })
  if (source_id !== undefined) params.set('source_id', source_id)
  if (partner_id !== undefined) params.set('partner_id', partner_id)
  return `/prospek?${params.toString()}`
}

// Most leads have an outcome after a month. The day the period ends does not
// count, because leads came in until midnight.
export const isYoung = ({ to }: Period, today: string) => addDays(to, 30) >= today

// Months from about a quarter on, because hundreds of days are only noise.
export const granularityOf = ({ from, to }: Period): 'day' | 'month' =>
  daysFromTo(from, to) <= 92 ? 'day' : 'month'
