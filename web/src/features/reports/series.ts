import type { Point } from '../../components/LineChart'
import { formatDays, formatMonth, formatShortDay } from '../../lib/format'
import type { TimeseriesReport } from './queries'

// The two periods are as long as each other, so their first points lie on top of
// each other, and so on. Counted in months one can have a point more.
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
    const now = current.buckets[index]
    const then = before[index]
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
