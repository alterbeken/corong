import { infiniteQueryOptions, queryOptions, type QueryClient } from '@tanstack/react-query'

import type { Api } from '../../lib/api/client'
import { unwrap } from '../../lib/api/errors'
import type { components } from '../../lib/api/schema.gen'
import type { LeadFilters } from './filters'
import type { LeadOrder } from './order'

export type Lead = components['schemas']['Lead']
export type LeadDetail = components['schemas']['LeadDetail']
export type ContactItem = components['schemas']['ContactItem']
export type ContactFilters = Pick<LeadFilters, 'source_id' | 'partner_id'>

// For a moment after an update the API can still be the one from before there were notes and
// follow-up days.
type EarlierLead = Omit<Lead, 'follow_up_on'> & Partial<Pick<Lead, 'follow_up_on'>>
type EarlierDetail = Omit<LeadDetail, 'notes' | 'lead'> &
  Partial<Pick<LeadDetail, 'notes'>> & { lead: EarlierLead }
const complete = (detail: EarlierDetail): LeadDetail => ({
  ...detail,
  lead: { ...detail.lead, follow_up_on: detail.lead.follow_up_on ?? null },
  notes: detail.notes ?? [],
})

// Every key starts with leads, so a change can refresh all of them at once.
export const leadsQuery = (api: Api, filters: LeadFilters, sort: LeadOrder) =>
  infiniteQueryOptions({
    queryKey: ['leads', 'list', filters, sort],
    initialPageParam: undefined as string | undefined,
    queryFn: async ({ pageParam, signal }) =>
      unwrap(
        await api.GET('/api/v1/leads', {
          params: { query: { ...filters, sort, cursor: pageParam } },
          signal,
        }),
      ),
    getNextPageParam: (page) => page.next_cursor ?? undefined,
  })

// For the years that can be picked. Null without a lead.
export const oldestLeadQuery = (api: Api) =>
  queryOptions({
    queryKey: ['leads', 'oldest'],
    queryFn: async ({ signal }) => {
      const { items } = unwrap(
        await api.GET('/api/v1/leads', {
          params: { query: { sort: 'created_at', limit: 1 } },
          signal,
        }),
      )
      return items[0] ?? null
    },
  })

export const leadQuery = (api: Api, id: string) =>
  queryOptions({
    queryKey: ['leads', 'detail', id],
    queryFn: async ({ signal }) =>
      complete(
        unwrap(
          await api.GET('/api/v1/leads/{lead_id}', { params: { path: { lead_id: id } }, signal }),
        ),
      ),
  })

export const toContactQuery = (api: Api, filters: ContactFilters) =>
  infiniteQueryOptions({
    queryKey: ['leads', 'contact', 'list', filters],
    initialPageParam: undefined as string | undefined,
    queryFn: async ({ pageParam, signal }) =>
      unwrap(
        await api.GET('/api/v1/leads/to-contact', {
          params: { query: { ...filters, cursor: pageParam } },
          signal,
        }),
      ),
    getNextPageParam: (page) => page.next_cursor ?? undefined,
  })

export const contactCountsQuery = (api: Api, filters: ContactFilters) =>
  queryOptions({
    queryKey: ['leads', 'contact', 'counts', filters],
    queryFn: async ({ signal }) =>
      unwrap(
        await api.GET('/api/v1/leads/to-contact/counts', { params: { query: filters }, signal }),
      ),
  })

// Asks for everything about leads again. Whom to contact only the next time it is opened: there
// a row that was just moved stays where it is, with the way back.
export async function othersChanged(queryClient: QueryClient, except?: 'detail') {
  await queryClient.invalidateQueries({ queryKey: ['leads', 'contact'], refetchType: 'none' })
  await queryClient.invalidateQueries({
    queryKey: ['leads'],
    predicate: ({ queryKey }) => queryKey[1] !== except && queryKey[1] !== 'contact',
  })
}

// After a change to one lead. The answer already is its new detail, so only the lists
// and the reports are asked for again.
export async function leadChanged(queryClient: QueryClient, api: Api, detail: LeadDetail) {
  queryClient.setQueryData(leadQuery(api, detail.lead.id).queryKey, complete(detail))
  await othersChanged(queryClient, 'detail')
}
