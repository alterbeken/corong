import { addDays } from './calendar'

// The rules are in docs/analytics.md. Every day here is one of the organization's calendar,
// written as in calendar.ts, and today has to come from todayIn.

export interface Period {
  from: string
  to: string
}

export interface Quarter {
  year: number
  number: 1 | 2 | 3 | 4
}

export const quarterNumbers = [1, 2, 3, 4] as const

const lastDays = { 1: '03-31', 2: '06-30', 3: '09-30', 4: '12-31' } as const
const firstDays = { 1: '01-01', 2: '04-01', 3: '07-01', 4: '10-01' } as const

const yearText = (year: number) => String(year).padStart(4, '0')

// Its first and its last day, also if that is still to come.
export const datesOf = ({ year, number }: Quarter): Period => ({
  from: `${yearText(year)}-${firstDays[number]}`,
  to: `${yearText(year)}-${lastDays[number]}`,
})

export function quarterOf(day: string): Quarter {
  const year = Number(day.slice(0, 4))
  const number = quarterNumbers.find((one) => day.slice(5) <= lastDays[one]) ?? 4
  return { year, number }
}

const before = (quarter: Quarter) => quarterOf(addDays(datesOf(quarter).from, -1))

export const isSameQuarter = (a: Quarter, b: Quarter) => a.year === b.year && a.number === b.number

export const hasBegun = (quarter: Quarter, today: string) => datesOf(quarter).from <= today

// Days to come would count as days without leads.
export const untilToday = ({ from, to }: Period, today: string): Period => ({
  from,
  to: to > today ? today : to,
})

// A few days say little, so a new quarter takes over on its day 15.
const newDays = 14

export const isNewQuarter = (today: string) =>
  addDays(datesOf(quarterOf(today)).from, newDays) > today

export const usualQuarter = (today: string): Quarter =>
  isNewQuarter(today) ? before(quarterOf(today)) : quarterOf(today)

export const usualPeriod = (today: string): Period =>
  untilToday(datesOf(usualQuarter(today)), today)

// How long after its last day the win rate and the revenue of a period say little.
export const youngDays = 30

// The first day on which they can be compared.
export const comparedFrom = ({ to }: Period) => addDays(to, youngDays + 1)

// The newest quarter whose win rate can be compared.
export function newestSettledQuarter(today: string): Quarter {
  let quarter = quarterOf(today)
  while (comparedFrom(datesOf(quarter)) > today) quarter = before(quarter)
  return quarter
}

// The quarter a period is in, or undefined if it is in more than one.
export function quarterIn(period: Period, today: string): Quarter | undefined {
  const { from, to } = untilToday(period, today)
  const quarter = quarterOf(from)
  return isSameQuarter(quarter, quarterOf(to)) ? quarter : undefined
}

// Whether it leaves out some days its quarter has had so far.
export function isNarrowed(period: Period, today: string): boolean {
  const quarter = quarterIn(period, today)
  if (quarter === undefined) return false
  const [shown, whole] = [untilToday(period, today), untilToday(datesOf(quarter), today)]
  return shown.from !== whole.from || shown.to !== whole.to
}

// The dates to write down for a period. A whole quarter gets its last day, also if that is still
// to come. Until today would be some days of it tomorrow.
export function lastingDates(period: Period, today: string): Period {
  const quarter = quarterIn(period, today)
  return quarter === undefined || isNarrowed(period, today) ? period : datesOf(quarter)
}

// The same quarter in another year, or the newest one that has begun by then.
export function quarterInYear(year: number, number: Quarter['number'], today: string): Quarter {
  const newest = quarterOf(today)
  return year === newest.year && number > newest.number ? newest : { year, number }
}

// From the year of the oldest lead to this one, newest first. Without a lead only this one.
// The year that is shown is always there.
export function yearsToPick(oldest: string | undefined, shown: string, today: string): number[] {
  const yearOf = (day: string) => quarterOf(day).year
  const last = yearOf(today)
  const first = Math.min(yearOf(oldest ?? today), last)
  const years = Array.from({ length: last - first + 1 }, (_, index) => last - index)
  const picked = yearOf(shown)
  return years.includes(picked) ? years : [...years, picked].sort((a, b) => b - a)
}
