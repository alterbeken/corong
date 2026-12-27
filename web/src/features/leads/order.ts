import type { LeadFilters } from './filters'
import type { Stage } from './stages'

// The names are those of the API.
export type LeadOrder = '-created_at' | 'waiting'

// Whoever is won or lost waits for nothing.
export const ordersFor = (stage: Stage | undefined): LeadOrder[] =>
  stage === 'won' || stage === 'lost' ? ['-created_at'] : ['-created_at', 'waiting']

// New leads are the ones nobody has answered, so the one that waits the longest is first.
export const usualOrder = (stage: Stage | undefined): LeadOrder =>
  stage === 'new' ? 'waiting' : '-created_at'

export function readOrder(params: URLSearchParams, { stage }: LeadFilters): LeadOrder {
  const asked = params.get('sort')
  return ordersFor(stage).find((one) => one === asked) ?? usualOrder(stage)
}

// Only written down if it is not the usual one, so that another stage brings its own.
export function withOrder(
  params: URLSearchParams,
  { stage }: LeadFilters,
  order: LeadOrder,
): URLSearchParams {
  const next = new URLSearchParams(params)
  if (order === usualOrder(stage)) next.delete('sort')
  else next.set('sort', order)
  return next
}
