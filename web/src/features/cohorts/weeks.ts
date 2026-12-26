import { addDays } from '../../lib/calendar'
import type { Cohort, CohortsReport } from '../reports/queries'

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

export const leadsIn = (weeks: Cohort[]) => weeks.reduce((sum, { leads }) => sum + leads, 0)

export interface SameWeeks {
  weeks: number
  leads: number
  // The longest of the spans that all these weeks have had. Undefined without any week.
  longest: Span | undefined
  // How many were won within a span, and their share. Null if the weeks are too young.
  within: (span: Span) => { won: number; share: number } | null
}

// The weeks that are old enough for the longest span that any week is old enough for.
// All spans are worked out from these, because each from weeks of its own could say that
// more were won within 7 days than within 30.
export function sameWeeks(weeks: Cohort[]): SameWeeks {
  const oldFor = (span: Span) => weeks.filter((week) => wonIn(week, span).share !== null)
  const longest = spans.findLast((span) => oldFor(span).length > 0)
  const old = longest === undefined ? [] : oldFor(longest)
  const leads = leadsIn(old)
  return {
    weeks: old.length,
    leads,
    longest,
    within: (span) => {
      if (longest === undefined || span > longest) return null
      const won = old.reduce((sum, week) => sum + wonIn(week, span).count, 0)
      return { won, share: won / leads }
    },
  }
}

// Only weeks that had all their days are compared, so their age is no reason to wait. The
// previous ones need all three figures too.
export const isCompared = ({ previous }: CohortsReport) =>
  previous !== undefined && sameWeeks(previous.cohorts).longest === 30
