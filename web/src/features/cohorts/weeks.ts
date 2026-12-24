import { addDays } from '../../lib/calendar'
import type { Cohort } from '../reports/queries'

// Days a lead had to be won in.
export const spans = [7, 14, 30] as const
export type Span = (typeof spans)[number]

const wonIn = (week: Cohort, span: Span) =>
  span === 7 ? week.won_7d : span === 14 ? week.won_14d : week.won_30d

export type Won =
  // No leads, so there is no share of them.
  | { state: 'none' }
  // Some leads of the week have not had their days yet. ready is the day they have.
  | { state: 'young'; count: number; ready: string }
  | { state: 'old'; count: number; share: number }

export function wonWithin(week: Cohort, span: Span): Won {
  const { count, share } = wonIn(week, span)
  if (week.leads === 0) return { state: 'none' }
  // The leads of the last day came in until midnight.
  if (share === null) return { state: 'young', count, ready: addDays(week.end, span + 1) }
  return { state: 'old', count, share }
}

export interface Matured {
  weeks: number
  leads: number
  won: number
  share: number | null
}

// All weeks together that are old enough. Every lead in it had the same number of
// days, so unlike the plain win rate it can be compared with the previous period.
export function matured(weeks: Cohort[], span: Span): Matured {
  const old = weeks.filter((week) => wonIn(week, span).share !== null)
  const leads = old.reduce((sum, week) => sum + week.leads, 0)
  const won = old.reduce((sum, week) => sum + wonIn(week, span).count, 0)
  return { weeks: old.length, leads, won, share: leads === 0 ? null : won / leads }
}

export const leadsIn = (weeks: Cohort[]) => weeks.reduce((sum, { leads }) => sum + leads, 0)
