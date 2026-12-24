import type { Axis } from '../../components/LineChart'
import type { operations } from '../../lib/api/schema.gen'
import {
  formatCompactRupiah,
  formatDecimal,
  formatNumber,
  formatPercent,
  formatPoints,
  formatShortPercent,
  formatSignedPercent,
  formatWait,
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
  direction: 'better' | 'worse' | 'same'
}

// Undefined when the previous value gives nothing to compare with.
export function difference(
  kind: Kind,
  current: number | null,
  previous: number | null,
): Difference | undefined {
  if (current === null || previous === null) return undefined
  let text: string
  let unchanged: string
  if (kind === 'rate') {
    text = formatPoints(current - previous)
    unchanged = formatPoints(0)
  } else if (kind === 'wait') {
    const slower = current - previous
    text = `${slower > 0 ? '+' : ''}${formatWait(slower)}`
    unchanged = formatWait(0)
  } else {
    if (previous === 0) return undefined
    text = formatSignedPercent(current / previous - 1)
    unchanged = formatSignedPercent(0)
  }
  // What looks like no change is not called better or worse.
  if (text.replace(/^[+\u2212]/, '') === unchanged) return { text: unchanged, direction: 'same' }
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
      return { unit: unit.seconds, format: (value) => `${formatDecimal(value)} ${unit.name}` }
    }
  }
  if (kind === 'rate') return { unit: 1, format: formatShortPercent }
  return { unit: 1, whole: true, format: kind === 'rupiah' ? formatCompactRupiah : formatNumber }
}
