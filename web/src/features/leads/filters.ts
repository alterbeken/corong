import { isDay, todayIn } from '../../lib/calendar'
import type { Lead } from './queries'
import { stages, type Stage } from './stages'

// The names are those of the API, so an address says the same as a request.
export interface LeadFilters {
  stage?: Stage
  source_id?: string
  partner_id?: string
  from?: string
  to?: string
  q?: string
}

export const filterNames = ['stage', 'source_id', 'partner_id', 'from', 'to', 'q'] as const

export const minSearch = 3
export const maxSearch = 120

const uuid = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

export const isId = (text: string) => uuid.test(text)

const accepts: Record<keyof LeadFilters, (text: string) => boolean> = {
  stage: (text) => (stages as readonly string[]).includes(text),
  source_id: isId,
  partner_id: isId,
  from: isDay,
  to: isDay,
  q: (text) => text.trim().length >= minSearch && text.length <= maxSearch,
}

// Leaves out what the API would refuse, so an address someone edited by hand
// still shows a list.
export function readFilters(params: URLSearchParams): LeadFilters {
  const filters: Record<string, string> = {}
  for (const name of filterNames) {
    const text = params.get(name)
    if (text !== null && accepts[name](text)) filters[name] = text
  }
  if (filters.from !== undefined && filters.to !== undefined && filters.to < filters.from) {
    delete filters.to
  }
  return filters
}

// Whether a lead is in the list with these filters. The search also finds phone numbers,
// which a page may not know, so it is not looked at.
export function matches(filters: LeadFilters, lead: Lead, timeZone: string): boolean {
  const day = todayIn(timeZone, new Date(lead.created_at))
  return (
    (filters.stage ?? lead.stage) === lead.stage &&
    (filters.source_id ?? lead.source.id) === lead.source.id &&
    (filters.partner_id ?? lead.partner?.id) === lead.partner?.id &&
    (filters.from ?? day) <= day &&
    (filters.to ?? day) >= day
  )
}

// Keeps parameters that are not filters. An empty value removes the filter.
export function withFilter(params: URLSearchParams, name: string, value: string): URLSearchParams {
  const next = new URLSearchParams(params)
  if (value === '') next.delete(name)
  else next.set(name, value)
  return next
}
