import type { BreakdownItem, ResponseTime } from '../reports/queries'

// What has to be true before a difference is worth a sentence. The reasons are in
// docs/analytics.md.
export const fewestLeads = 50
export const fewestExpected = 5
export const standardErrors = 3
export const relativeGap = 0.2

// Exactly on a threshold counts, and fractions come out a hair below it.
const atLeast = (value: number, threshold: number) => value >= threshold - 1e-9

export interface Group {
  leads: number
  won: number
  lost: number
}

export interface Insight {
  about: 'source' | 'partner' | 'wait'
  // Of the source or partner.
  name?: string
  group: Group
  // All other leads of the same report.
  rest: Group
}

export const openOf = ({ leads, won, lost }: Group) => leads - won - lost

// Open leads count as not won. With more of them than of the others, a win rate says how
// young the leads are and not how good.
export const mostlyOpen = (group: Group) => openOf(group) * 2 > group.leads

export const winRate = ({ won, leads }: Pick<Group, 'won' | 'leads'>) => won / leads

const gap = ({ group, rest }: Insight) => Math.abs(winRate(group) - winRate(rest))

export function isMeaningful({ group, rest }: Pick<Insight, 'group' | 'rest'>): boolean {
  const both = [group, rest]
  if (both.some(({ leads }) => leads < fewestLeads)) return false
  if (both.some(mostlyOpen)) return false
  // If the two were alike, this is how often a lead of either would be won.
  const alike = (group.won + rest.won) / (group.leads + rest.leads)
  // With less, the standard error says little.
  if (both.some(({ leads }) => !atLeast(leads * Math.min(alike, 1 - alike), fewestExpected)))
    return false
  const difference = Math.abs(winRate(group) - winRate(rest))
  const standardError = Math.sqrt(alike * (1 - alike) * (1 / group.leads + 1 / rest.leads))
  return (
    atLeast(difference, standardErrors * standardError) &&
    atLeast(difference, relativeGap * winRate(rest))
  )
}

export const add = (groups: Group[]): Group =>
  groups.reduce(
    (sum, { leads, won, lost }) => ({
      leads: sum.leads + leads,
      won: sum.won + won,
      lost: sum.lost + lost,
    }),
    { leads: 0, won: 0, lost: 0 },
  )

// The one that is furthest from the others. Only one, because a source that is far
// below pushes the rest above the average, which would say the same thing twice.
export function furthest(about: 'source' | 'partner', items: BreakdownItem[]): Insight[] {
  const all = add(items)
  let best: Insight | undefined
  for (const { name, leads, won, lost } of items) {
    // Leads without a partner count for the rest but are nobody's result.
    if (name === null) continue
    const rest = { leads: all.leads - leads, won: all.won - won, lost: all.lost - lost }
    const insight = { about, name, group: { leads, won, lost }, rest }
    if (isMeaningful(insight) && (best === undefined || gap(insight) > gap(best))) best = insight
  }
  return best === undefined ? [] : [best]
}

const hour = 3600

export function quickAnswers({ buckets }: ResponseTime): Insight[] {
  const quick = buckets.filter(({ to_seconds: to }) => to !== null && to <= hour)
  const slow = buckets.filter((bucket) => !quick.includes(bucket))
  const insight = { about: 'wait' as const, group: add(quick), rest: add(slow) }
  return isMeaningful(insight) ? [insight] : []
}

export interface InsightReports {
  // Left out when the report is filtered by it: one source has no others.
  sources?: BreakdownItem[]
  partners?: BreakdownItem[]
  responseTime: ResponseTime
}

// The widest gap first.
export const insightsFrom = ({ sources = [], partners = [], responseTime }: InsightReports) =>
  [
    ...furthest('source', sources),
    ...furthest('partner', partners),
    ...quickAnswers(responseTime),
  ].sort((a, b) => gap(b) - gap(a))
