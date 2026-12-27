import { infiniteQueryOptions, queryOptions, type QueryClient } from '@tanstack/react-query'

import type { Api } from '../../lib/api/client'
import { unwrap } from '../../lib/api/errors'
import type { components } from '../../lib/api/schema.gen'
import type { LeadFilters } from './filters'
import type { LeadOrder } from './order'

export type Lead = components['schemas']['Lead']
export type LeadDetail = components['schemas']['LeadDetail']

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
      unwrap(
        await api.GET('/api/v1/leads/{lead_id}', { params: { path: { lead_id: id } }, signal }),
      ),
  })

// After a change to one lead. The answer already is its new detail, so only the lists
// and the reports are asked for again.
export async function leadChanged(queryClient: QueryClient, api: Api, detail: LeadDetail) {
  queryClient.setQueryData(leadQuery(api, detail.lead.id).queryKey, detail)
  await queryClient.invalidateQueries({
    queryKey: ['leads'],
    predicate: ({ queryKey }) => queryKey[1] !== 'detail',
  })
}
