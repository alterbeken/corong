import type { components } from '../lib/api/schema.gen'

type Schemas = components['schemas']

export const november = { from: '2026-11-01', to: '2026-11-30' }
export const october = { from: '2026-10-02', to: '2026-10-31' }

const ratio = (part: number, whole: number | undefined) =>
  whole === undefined || whole === 0 ? null : part / whole

// reached per stage from new to won, lost per stage from new to proposal.
export const funnelOf = (
  reached: number[],
  lost: number[],
  period = november,
): Schemas['Funnel'] => ({
  ...period,
  lost: lost.reduce((sum, one) => sum + one, 0),
  stages: (['new', 'contacted', 'qualified', 'proposal', 'won'] as const).map((stage, index) => {
    const here = reached[index] ?? 0
    return {
      stage,
      reached: here,
      from_previous: ratio(here, reached[index - 1]),
      from_first: ratio(here, reached[0]),
      lost_here: lost[index] ?? 0,
      open_here: stage === 'won' ? 0 : here - (reached[index + 1] ?? 0) - (lost[index] ?? 0),
    }
  }),
})

export const overviewNow: Schemas['Overview'] = {
  ...november,
  leads: 347,
  contacted: 268,
  qualified: 151,
  won: 64,
  lost: 125,
  contacted_rate: 268 / 347,
  qualified_rate: 151 / 347,
  win_rate: 64 / 347,
  closed_win_rate: 64 / 189,
  revenue_idr: 186_412_500,
  won_without_value: 3,
  median_seconds_to_contact: 47 * 60,
}

export const overviewBefore: Schemas['Overview'] = {
  ...overviewNow,
  ...october,
  leads: 312,
  won: 71,
  win_rate: 71 / 312,
  median_seconds_to_contact: 38 * 60,
}

export const daily = (
  period: typeof november,
  values: (number | null)[],
): Schemas['Timeseries'] => ({
  ...period,
  buckets: values.map((value, index) => {
    const day = new Date(Date.parse(period.from) + index * 86_400_000).toISOString().slice(0, 10)
    return { start: day, end: day, value }
  }),
})
