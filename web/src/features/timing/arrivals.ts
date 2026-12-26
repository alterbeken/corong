import { addDays } from '../../lib/calendar'
import type { Period } from '../reports/filters'
import type { Heatmap } from '../reports/queries'

export const weekdays = [1, 2, 3, 4, 5, 6, 7] as const
export type Weekday = (typeof weekdays)[number]
export const hours = Array.from({ length: 24 }, (_, hour) => hour)

// Whole hours, first and last. None runs past midnight, so the four add up to the day.
export const parts = [
  { name: 'morning', first: 0, last: 10 },
  { name: 'noon', first: 11, last: 14 },
  { name: 'afternoon', first: 15, last: 17 },
  { name: 'night', first: 18, last: 23 },
] as const
export type Part = (typeof parts)[number]

// With fewer leads the busiest hour is the one where two people happened to write.
export const fewestLeads = 30

// How often a weekday is in the period. Thirty days have five of two weekdays and
// four of the others.
export function timesInPeriod({ from, to }: Period, weekday: Weekday): number {
  let first = from
  // Sunday is 0 in JavaScript and 7 in the API.
  while (weekdayOf(first) !== weekday) first = addDays(first, 1)
  if (first > to) return 0
  return Math.floor((Date.parse(to) - Date.parse(first)) / (7 * 86_400_000)) + 1
}

export interface Arrivals {
  total: number
  at: (weekday: Weekday, hour: number) => number
  onDay: (weekday: Weekday) => number
  inHour: (hour: number) => number
  // Without a weekday of all of them.
  inPart: (part: Part, weekday?: Weekday) => number
  // How often an hour of a weekday is in the period so far.
  times: (weekday: Weekday, hour?: number) => number
  // Of a whole day. Null while there are hours of it that have not been in the period.
  perDay: (weekday: Weekday) => number | null
  // Some weekdays had more chances than others.
  uneven: boolean
  // The period ends today.
  unfinished: boolean
}

const sum = (values: number[]) => values.reduce((total, one) => total + one, 0)

export interface Moment {
  day: string
  hour: number
}

const weekdayOf = (day: string) => new Date(day).getUTCDay() || 7

// Without now the period is over.
export function arrivalsOf({ cells, ...period }: Heatmap, now?: Moment): Arrivals {
  const counts = new Map(cells.map(({ weekday, hour, leads }) => [weekday * 24 + hour, leads]))
  const at = (weekday: Weekday, hour: number) => counts.get(weekday * 24 + hour) ?? 0
  const inHour = (hour: number) => sum(weekdays.map((weekday) => at(weekday, hour)))
  const onDay = (weekday: Weekday) => sum(hours.map((hour) => at(weekday, hour)))
  const days = new Map(weekdays.map((weekday) => [weekday, timesInPeriod(period, weekday)]))
  const unfinished = now?.day === period.to
  const times = (weekday: Weekday, hour = 0) => {
    const toCome = unfinished && weekday === weekdayOf(now.day) && hour > now.hour
    return (days.get(weekday) ?? 0) - (toCome ? 1 : 0)
  }
  return {
    total: sum([...counts.values()]),
    at,
    onDay,
    inHour,
    inPart: ({ first, last }, weekday) =>
      sum(
        hours
          .slice(first, last + 1)
          .map((hour) => (weekday === undefined ? inHour(hour) : at(weekday, hour))),
      ),
    times,
    perDay: (weekday) => {
      const often = times(weekday)
      const last = times(weekday, 23)
      if (last === 0) return null
      // Every hour by itself, so the evening to come does not make today look quiet.
      return often === last
        ? onDay(weekday) / often
        : sum(hours.map((hour) => at(weekday, hour) / times(weekday, hour)))
    },
    uneven: new Set(days.values()).size > 1,
    unfinished,
  }
}

export interface Busiest<Item> {
  // More than one when they are equally busy.
  items: Item[]
  leads: number
}

function busiest<Item>(
  { total }: Arrivals,
  items: readonly Item[],
  // Null when it is not known.
  leadsOf: (item: Item) => number | null,
): Busiest<Item> | undefined {
  if (total < fewestLeads) return undefined
  const leads = Math.max(0, ...items.map((item) => leadsOf(item) ?? 0))
  // Nothing is the busiest when none has any. All leads can be from today, which has no
  // average until it is over.
  if (leads === 0) return undefined
  return { items: items.filter((item) => leadsOf(item) === leads), leads }
}

// By the average, so a weekday does not win for being in the period more often.
export const busiestDays = (arrivals: Arrivals) => busiest(arrivals, weekdays, arrivals.perDay)

export const busiestHours = (arrivals: Arrivals) => busiest(arrivals, hours, arrivals.inHour)

// The one with the most leads. They are not equally long, so it can have quieter hours
// than another.
export const fullestParts = (arrivals: Arrivals) =>
  busiest(arrivals, parts, (part) => arrivals.inPart(part))

export const levels = [1, 2, 3, 4] as const
export type Level = 0 | (typeof levels)[number]

// Quarters of the busiest cell. 0 is only for no leads at all.
export const levelOf = (leads: number, highest: number) =>
  (highest === 0 ? 0 : Math.ceil((leads / highest) * levels.length)) as Level

// Which numbers have a level. With a busiest cell below 4 some have none.
export function rangeOf(level: Level, highest: number): [number, number] | undefined {
  if (level === 0) return [0, 0]
  const from = Math.floor((highest * (level - 1)) / levels.length) + 1
  const to = Math.floor((highest * level) / levels.length)
  return from > to ? undefined : [from, to]
}
