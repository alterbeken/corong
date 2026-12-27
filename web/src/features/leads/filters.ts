import { isDay, todayIn } from '../../lib/calendar'
import { untilToday, type Period } from '../../lib/quarters'
import { isLostFilter, type LostFilter } from './lostReasons'
import type { Lead } from './queries'
import { stages, type Stage } from './stages'

// The names are those of the API, so an address says the same as a request.
export interface LeadFilters {
  stage?: Stage
  source_id?: string
  partner_id?: string
  // The leads of one CSV file.
  import_id?: string
  // Why they were lost. Only together with that stage.
  lost_reason?: LostFilter
  // Open leads that are too old for the list of whom to contact.
  over_30?: 'new' | 'quiet'
  from?: string
  to?: string
  q?: string
}

const filterNames = ['stage', 'source_id', 'partner_id', 'import_id', 'lost_reason', 'q'] as const
// In the address both views of the list have one name: contact=due is whom to contact, and the
// other two are the older leads it leaves out.
const contactName = 'contact'
const olderLeads: Partial<Record<string, 'new' | 'quiet'>> = {
  new_over_30: 'new',
  quiet_over_30: 'quiet',
}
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
  lost_reason: isLostFilter,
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
  if (filters.stage !== 'lost') delete filters.lost_reason
  const older = olderLeads[params.get(contactName) ?? '']
  if (older !== undefined) filters.over_30 = older
  const written = writtenPeriod(params, today)
  return written === undefined || written === false ? filters : { ...filters, ...written }
}

export const isToContact = (params: URLSearchParams) => params.get(contactName) === 'due'

// The other view, with the filters that both have.
export function viewPath(params: URLSearchParams, view: 'all' | 'contact'): string {
  const next = new URLSearchParams(view === 'contact' ? { [contactName]: 'due' } : {})
  for (const name of ['source_id', 'partner_id'] as const) {
    const id = params.get(name)
    if (id !== null && isId(id)) next.set(name, id)
  }
  return next.size === 0 ? '/prospek' : `/prospek?${next.toString()}`
}

// The leads that whom to contact leaves out, with the same source and partner.
export function olderPath(
  filters: Pick<LeadFilters, 'source_id' | 'partner_id'>,
  which: 'new' | 'quiet',
) {
  const params = new URLSearchParams({ [contactName]: `${which}_over_30` })
  if (filters.source_id !== undefined) params.set('source_id', filters.source_id)
  if (filters.partner_id !== undefined) params.set('partner_id', filters.partner_id)
  return `/prospek?${params.toString()}`
}

export const isFiltered = (params: URLSearchParams, today: string): boolean =>
  Object.keys(readFilters(params, today)).length > 0

export function withoutFilters(params: URLSearchParams): URLSearchParams {
  const next = new URLSearchParams(params)
  for (const name of [...filterNames, ...periodNames, contactName]) next.delete(name)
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
    filters.lost_reason === undefined &&
    filters.over_30 === undefined &&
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
  const written = name === 'over_30' ? contactName : name
  if (value === '') next.delete(written)
  else next.set(written, value)
  // A reason says nothing about another stage.
  if (name === 'stage' && value !== 'lost') next.delete('lost_reason')
  return next
}
