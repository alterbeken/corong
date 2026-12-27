import { isDay, todayIn } from '../../lib/calendar'
import { untilToday, type Period } from '../../lib/quarters'
import type { Lead } from './queries'
import { stages, type Stage } from './stages'

// The names are those of the API, so an address says the same as a request.
export interface LeadFilters {
  stage?: Stage
  source_id?: string
  partner_id?: string
  // The leads of one CSV file.
  import_id?: string
  from?: string
  to?: string
  q?: string
}

const filterNames = ['stage', 'source_id', 'partner_id', 'import_id', 'q'] as const
// Without dates the list has every lead. Addresses from before that was so have period=all.
const periodNames = ['from', 'to', 'period'] as const

export const minSearch = 3
export const maxSearch = 120

const uuid = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

export const isId = (text: string) => uuid.test(text)

const accepts: Record<(typeof filterNames)[number], (text: string) => boolean> = {
  stage: (text) => (stages as readonly string[]).includes(text),
  source_id: isId,
  partner_id: isId,
  import_id: isId,
  q: (text) => text.trim().length >= minSearch && text.length <= maxSearch,
}

// The days in the address. Undefined if there are none, false if they cannot be used. An end
// without a start is fine here, unlike in the reports.
function writtenPeriod(
  params: URLSearchParams,
  today: string,
): Partial<Period> | false | undefined {
  const [from, to] = [params.get('from') ?? '', params.get('to') ?? '']
  if (from === '' && to === '') return undefined
  if ((from !== '' && !isDay(from)) || (to !== '' && !isDay(to))) return false
  if (from === '') return { to }
  const period = untilToday({ from, to: to === '' ? today : to }, today)
  return period.to < period.from ? false : period
}

export const hasUnusableDates = (params: URLSearchParams, today: string) =>
  writtenPeriod(params, today) === false

// Leaves out what the API would refuse, so an address someone edited by hand
// still shows a list. Without dates it has every lead, whenever it came in: who is
// waiting or is looked for may have come in long ago.
export function readFilters(params: URLSearchParams, today: string): LeadFilters {
  const filters: Record<string, string> = {}
  for (const name of filterNames) {
    const text = params.get(name)
    if (text !== null && accepts[name](text)) filters[name] = text
  }
  const written = writtenPeriod(params, today)
  return written === undefined || written === false ? filters : { ...filters, ...written }
}

export const isFiltered = (params: URLSearchParams, today: string): boolean =>
  Object.keys(readFilters(params, today)).length > 0

export function withoutFilters(params: URLSearchParams): URLSearchParams {
  const next = new URLSearchParams(params)
  for (const name of [...filterNames, ...periodNames]) next.delete(name)
  return next
}

export function withAllTime(params: URLSearchParams): URLSearchParams {
  const next = new URLSearchParams(params)
  for (const name of periodNames) next.delete(name)
  return next
}

// The list of everything one import added, and nothing else.
export const isOnlyImport = ({ import_id: importId, ...others }: LeadFilters) =>
  importId !== undefined && Object.keys(others).length === 0

// Six digits and more can be a phone number, see NormalizePhone in the API.
const maybePhone = (text: string) =>
  /^\+?[\d .()-]+$/.test(text) && text.replace(/\D/g, '').length >= 6

// Whether the search finds a lead. The page may not know the phone number of the lead, so
// a search for one is taken to match.
function isFound(search: string, { contact_name: name, external_id: code }: Lead): boolean {
  const text = search.trim().toLowerCase()
  return maybePhone(text) || [name, code ?? ''].some((one) => one.toLowerCase().includes(text))
}

// Whether a lead that was just added by hand is in the list with these filters.
export function matches(filters: LeadFilters, lead: Lead, timeZone: string): boolean {
  const day = todayIn(timeZone, new Date(lead.created_at))
  return (
    filters.import_id === undefined &&
    (filters.stage ?? lead.stage) === lead.stage &&
    (filters.source_id ?? lead.source.id) === lead.source.id &&
    (filters.partner_id ?? lead.partner?.id) === lead.partner?.id &&
    (filters.from ?? day) <= day &&
    (filters.to ?? day) >= day &&
    (filters.q === undefined || isFound(filters.q, lead))
  )
}

// Keeps parameters that are not filters. An empty value removes the filter.
export function withFilter(params: URLSearchParams, name: string, value: string): URLSearchParams {
  const next = new URLSearchParams(params)
  if (value === '') next.delete(name)
  else next.set(name, value)
  return next
}
