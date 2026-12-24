import { addDays } from '../../lib/calendar'
import type { Period } from '../reports/filters'
import type { Heatmap } from '../reports/queries'

export const weekdays = [1, 2, 3, 4, 5, 6, 7] as const
export type Weekday = (typeof weekdays)[number]
export const hours = Array.from({ length: 24 }, (_, hour) => hour)

// With fewer leads the busiest hour is the one where two people happened to write.
export const fewestLeads = 30

// How often a weekday is in the period. Thirty days have five of two weekdays and
// four of the others.
export function timesInPeriod({ from, to }: Period, weekday: Weekday): number {
  let first = from
  // Sunday is 0 in JavaScript and 7 in the API.
  while ((new Date(first).getUTCDay() || 7) !== weekday) first = addDays(first, 1)
  if (first > to) return 0
  return Math.floor((Date.parse(to) - Date.parse(first)) / (7 * 86_400_000)) + 1
}

export interface Arrivals {
  total: number
  highest: number
  at: (weekday: Weekday, hour: number) => number
  onDay: (weekday: Weekday) => number
  inHour: (hour: number) => number
  // Null for a weekday that is not in the period.
  perDay: (weekday: Weekday) => number | null
  // Some weekdays had more chances than others.
  uneven: boolean
}

const sum = (values: number[]) => values.reduce((total, one) => total + one, 0)

export function arrivalsOf({ cells, ...period }: Heatmap): Arrivals {
  const counts = new Map(cells.map(({ weekday, hour, leads }) => [weekday * 24 + hour, leads]))
  const at = (weekday: Weekday, hour: number) => counts.get(weekday * 24 + hour) ?? 0
  const onDay = (weekday: Weekday) => sum(hours.map((hour) => at(weekday, hour)))
  const times = new Map(weekdays.map((weekday) => [weekday, timesInPeriod(period, weekday)]))
  return {
    total: sum([...counts.values()]),
    highest: Math.max(0, ...counts.values()),
    at,
    onDay,
    inHour: (hour) => sum(weekdays.map((weekday) => at(weekday, hour))),
    perDay: (weekday) => {
      const often = times.get(weekday) ?? 0
      return often === 0 ? null : onDay(weekday) / often
    },
    uneven: new Set(times.values()).size > 1,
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
  leadsOf: (item: Item) => number,
): Busiest<Item> | undefined {
  if (total < fewestLeads) return undefined
  const leads = Math.max(...items.map(leadsOf))
  return { items: items.filter((item) => leadsOf(item) === leads), leads }
}

// By the average, so a weekday does not win for being in the period more often.
export const busiestDays = (arrivals: Arrivals) =>
  busiest(arrivals, weekdays, (weekday) => arrivals.perDay(weekday) ?? 0)

export const busiestHours = (arrivals: Arrivals) => busiest(arrivals, hours, arrivals.inHour)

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
