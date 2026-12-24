import { infiniteQueryOptions, queryOptions } from '@tanstack/react-query'

import type { Api } from '../../lib/api/client'
import { unwrap } from '../../lib/api/errors'
import type { components } from '../../lib/api/schema.gen'
import type { LeadFilters } from './filters'

export type Lead = components['schemas']['Lead']
export type LeadDetail = components['schemas']['LeadDetail']

// Every key starts with leads, so a change can refresh all of them at once.
export const leadsQuery = (api: Api, filters: LeadFilters) =>
  infiniteQueryOptions({
    queryKey: ['leads', 'list', filters],
    initialPageParam: undefined as string | undefined,
    queryFn: async ({ pageParam, signal }) =>
      unwrap(
        await api.GET('/api/v1/leads', {
          params: { query: { ...filters, cursor: pageParam } },
          signal,
        }),
      ),
    getNextPageParam: (page) => page.next_cursor ?? undefined,
  })

export const leadQuery = (api: Api, id: string) =>
  queryOptions({
    queryKey: ['leads', 'detail', id],
    queryFn: async ({ signal }) =>
      unwrap(
        await api.GET('/api/v1/leads/{lead_id}', { params: { path: { lead_id: id } }, signal }),
      ),
  })
