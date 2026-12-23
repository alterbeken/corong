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

const uuid = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

function isDate(text: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false
  const date = new Date(`${text}T00:00:00Z`)
  // 2026-02-31 would silently become 3 March.
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(text)
}

const accepts: Record<keyof LeadFilters, (text: string) => boolean> = {
  stage: (text) => (stages as readonly string[]).includes(text),
  source_id: (text) => uuid.test(text),
  partner_id: (text) => uuid.test(text),
  from: isDate,
  to: isDate,
  q: (text) => text.trim().length >= minSearch && text.length <= 120,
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

// Keeps parameters that are not filters. An empty value removes the filter.
export function withFilter(
  params: URLSearchParams,
  name: keyof LeadFilters,
  value: string,
): URLSearchParams {
  const next = new URLSearchParams(params)
  if (value === '') next.delete(name)
  else next.set(name, value)
  return next
}
