import { todayIn } from '../../lib/calendar'
import { previousPeriod, type Period } from './filters'

interface Report {
  timezone: string
  // The first lead the business ever had. Null without any.
  first_lead_at: string | null
  current: Period
  previous?: object | undefined
}

// The day of the first lead, if the period before began earlier than that. Its numbers are then
// those of a part of its days, and next to them everything seems to have grown a lot.
export function recordedSince({ timezone, first_lead_at: first, current }: Report) {
  if (first === null) return undefined
  const day = todayIn(timezone, new Date(first))
  return day > previousPeriod(current).from ? day : undefined
}

// A report without the period before if that cannot be compared with, so no figure, line, column
// or legend has to ask for itself.
export const comparable = <One extends Report>(report: One) =>
  report.first_lead_at === null || recordedSince(report) !== undefined
    ? { ...report, previous: undefined }
    : report
