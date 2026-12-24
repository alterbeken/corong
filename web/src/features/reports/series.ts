import type { Point } from '../../components/LineChart'
import { formatDays, formatMonth, formatShortDay } from '../../lib/format'
import type { TimeseriesReport } from './queries'

// Puts the two periods on top of each other. Counted in months one can have a
// point more, a few days of a month at its start. The last points then belong
// together: December with June, and not with the end of May.
export function pointsOf(
  { current, previous }: TimeseriesReport,
  granularity: 'day' | 'month',
): Point[] {
  const before = previous?.buckets ?? []
  const labelOf = (bucket: { start: string } | undefined) =>
    bucket === undefined
      ? ''
      : granularity === 'day'
        ? formatShortDay(bucket.start)
        : formatMonth(bucket.start)
  const length = Math.max(current.buckets.length, before.length)
  return Array.from({ length }, (_, index) => {
    const now = current.buckets[index - length + current.buckets.length]
    const then = before[index - length + before.length]
    return {
      label: labelOf(now),
      title: now === undefined ? '' : formatDays(now.start, now.end),
      value: now?.value ?? null,
      previousLabel: labelOf(then),
      previousTitle: then === undefined ? '' : formatDays(then.start, then.end),
      previous: then?.value ?? null,
    }
  })
}
