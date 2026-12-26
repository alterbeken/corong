import type { Axis } from '../../components/LineChart'
import type { operations } from '../../lib/api/schema.gen'
import {
  formatCompactRupiah,
  formatAxisDecimal,
  formatNumber,
  formatPercent,
  formatPoints,
  formatShortPercent,
  formatSignedPercent,
  formatWait,
  percentShown,
} from '../../lib/format'

export type Metric = operations['getTimeseries']['parameters']['query']['metric']

export const metrics = [
  'leads',
  'contacted_rate',
  'qualified_rate',
  'win_rate',
  'revenue_idr',
  'median_seconds_to_contact',
] as const satisfies readonly Metric[]

export const readMetric = (params: URLSearchParams): Metric =>
  metrics.find((metric) => metric === params.get('metric')) ?? 'leads'

export type Kind = 'count' | 'rate' | 'rupiah' | 'wait'

export const kinds: Record<Metric, Kind> = {
  leads: 'count',
  contacted_rate: 'rate',
  qualified_rate: 'rate',
  win_rate: 'rate',
  revenue_idr: 'rupiah',
  median_seconds_to_contact: 'wait',
}

export const formats: Record<Kind, (value: number) => string> = {
  count: formatNumber,
  rate: formatPercent,
  rupiah: formatCompactRupiah,
  wait: formatWait,
}

export interface Difference {
  text: string
  // same: no change, or one too small to call.
  direction?: 'better' | 'worse' | 'same'
}

// What a number has to change by, as a part of what it was, before that is called better
// or worse. The reasons are in docs/analytics.md.
export const smallestChange = 0.05

// By the rounded percentage, so that what is written as 5,0% is always treated the same.
// After a zero every change is large.
const isSmall = (current: number, previous: number) =>
  previous !== 0 && percentShown(Math.abs(current / previous - 1)) < smallestChange * 100

// Both numbers are on the page, so their difference has to be the one a reader
// gets from them: 18 minutes after 17 is +1, also when it was 40 seconds.
const shownPoints = (current: number, previous: number) =>
  (percentShown(current) - percentShown(previous)) / 100
const shownSeconds = (current: number, previous: number) =>
  (Math.round(current / 60) - Math.round(previous / 60)) * 60

// Undefined when the previous value gives nothing to compare with. In a young
// period many leads are still open, so its rates and its revenue change but are
// not judged.
export function difference(
  kind: Kind,
  current: number | null,
  previous: number | null,
  young = false,
): Difference | undefined {
  if (current === null || previous === null) return undefined
  let text: string
  let unchanged: string
  if (kind === 'rate') {
    text = formatPoints(shownPoints(current, previous))
    unchanged = formatPoints(0)
  } else if (kind === 'wait') {
    // From two hours on the figures are rounded to more than a minute.
    const alike = formatWait(current) === formatWait(previous)
    const slower = alike ? 0 : shownSeconds(current, previous)
    text = `${slower > 0 ? '+' : ''}${formatWait(slower)}`
    unchanged = formatWait(0)
  } else {
    if (previous === 0) return undefined
    text = formatSignedPercent(current / previous - 1)
    unchanged = formatSignedPercent(0)
  }
  // What looks like no change is not called better or worse.
  if (text.replace(/^[+\u2212]/, '') === unchanged) return { text: unchanged, direction: 'same' }
  if (isSmall(current, previous)) return { text, direction: 'same' }
  if (young && (kind === 'rate' || kind === 'rupiah')) return { text }
  const up = current > previous
  // Waiting is the one number where less is better.
  return { text, direction: up === (kind !== 'wait') ? 'better' : 'worse' }
}

const waitUnits = [
  { below: 2 * 60 * 60, seconds: 60, name: 'menit' },
  { below: 48 * 60 * 60, seconds: 60 * 60, name: 'jam' },
  { below: Infinity, seconds: 24 * 60 * 60, name: 'hari' },
]

// Waits get one unit for the whole axis, and round numbers of it.
export function axisOf(kind: Kind, highest: number): Axis {
  if (kind === 'wait') {
    const unit = waitUnits.find(({ below }) => highest < below)
    if (unit !== undefined) {
      return {
        unit: unit.seconds,
        name: unit.name,
        format: (value) => `${formatAxisDecimal(value)} ${unit.name}`,
      }
    }
  }
  if (kind === 'rate') return { unit: 1, format: formatShortPercent }
  return { unit: 1, whole: true, format: kind === 'rupiah' ? formatCompactRupiah : formatNumber }
}
