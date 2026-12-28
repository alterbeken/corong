import type { components } from '../lib/api/schema.gen'

type Schemas = components['schemas']

// What every report says besides its numbers. The business is old enough for every period
// before to be compared with.
export const reportOf = { timezone: 'Asia/Jakarta', first_lead_at: '2024-01-08T02:00:00Z' }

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
  won_in_period: { leads: 71, revenue_idr: 214_500_000, without_value: 2 },
  median_seconds_to_contact: 47 * 60,
}

export const overviewBefore: Schemas['Overview'] = {
  ...overviewNow,
  ...october,
  leads: 312,
  won: 71,
  won_in_period: { leads: 58, revenue_idr: 171_250_000, without_value: 4 },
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

const waits = [0, 300, 900, 3600, 14_400, 86_400]

// leads and won per group of waiting time, from below 5 minutes to over a day.
export const responseTimeOf = (
  leads: number[],
  won: number[],
  not_contacted: number,
  period = november,
  lost_without_contact = 0,
): Schemas['ResponseTime'] => ({
  ...period,
  leads: leads.reduce((sum, one) => sum + one, not_contacted),
  not_contacted,
  lost_without_contact,
  median_seconds: 47 * 60,
  p90_seconds: 19 * 3600,
  buckets: waits.map((from_seconds, index) => ({
    from_seconds,
    to_seconds: waits[index + 1] ?? null,
    leads: leads[index] ?? 0,
    won: won[index] ?? 0,
    // Half of the others, so most leads of every group have an outcome.
    lost: Math.floor(((leads[index] ?? 0) - (won[index] ?? 0)) / 2),
    win_rate: ratio(won[index] ?? 0, leads[index]),
  })),
})

export const responseTimeNow = responseTimeOf(
  [31, 42, 71, 63, 44, 17],
  [12, 14, 19, 12, 6, 1],
  79,
  november,
  12,
)
export const responseTimeBefore = {
  ...responseTimeOf([38, 47, 66, 52, 35, 13], [15, 17, 20, 12, 6, 1], 61, october),
  median_seconds: 38 * 60,
}

// Leads per weekday, Monday 1, and hour. What is not named has none.
export const heatmapOf = (
  leads: [weekday: number, hour: number, leads: number][],
  period = november,
): Schemas['Heatmap'] => {
  const counts = new Map(leads.map(([weekday, hour, count]) => [weekday * 24 + hour, count]))
  return {
    ...period,
    cells: Array.from({ length: 168 }, (_, index) => ({
      weekday: Math.floor(index / 24) + 1,
      hour: index % 24,
      leads: counts.get(24 + index) ?? 0,
    })),
  }
}

// Won within 7, 14 and 30 days. The last ones are still too young when old is less
// than three.
export const cohort = (
  start: string,
  end: string,
  leads: number,
  won: [number, number, number],
  old = 3,
): Schemas['Cohort'] => {
  const within = (index: 0 | 1 | 2) => ({
    count: won[index],
    share: index < old ? ratio(won[index], leads) : null,
  })
  return { start, end, leads, won_7d: within(0), won_14d: within(1), won_30d: within(2) }
}

type Item = Schemas['BreakdownItem']

export const breakdownItem = (
  { id, name }: { id: string | null; name: string | null },
  leads: number,
  won: number,
  lost: number,
  more: Partial<Item> = {},
): Item => ({
  id,
  name,
  leads,
  share: 0.5,
  contacted: Math.max(won, Math.round(leads * 0.8)),
  won,
  lost,
  win_rate: ratio(won, leads),
  closed_win_rate: ratio(won, won + lost),
  revenue_idr: won * 1_275_000,
  won_without_value: 0,
  median_seconds_to_contact: 47 * 60,
  ...more,
})
