import { infiniteQueryOptions, queryOptions } from '@tanstack/react-query'

import type { Api } from '../../lib/api/client'
import { unwrap } from '../../lib/api/errors'
import type { components } from '../../lib/api/schema.gen'

type Schemas = components['schemas']
export type Member = Schemas['Member']
export type Role = Schemas['Role']
export type Invite = Schemas['Invite']
export type ApiKey = Schemas['ApiKey']
export type AuditEntry = Schemas['AuditEntry']

export const roles = ['viewer', 'admin', 'owner'] as const satisfies Role[]

// The roles someone may give, or take away from those who have them. The same
// rule as MayAppoint in the API, which has the last word.
export const rolesFor = (role: Role): Role[] =>
  role === 'owner' ? [...roles] : role === 'admin' ? ['viewer', 'admin'] : []

export const membersQuery = (api: Api) =>
  queryOptions({
    queryKey: ['members'],
    queryFn: async ({ signal }) => unwrap(await api.GET('/api/v1/org/members', { signal })).items,
  })

export const invitesQuery = (api: Api) =>
  queryOptions({
    queryKey: ['invites'],
    queryFn: async ({ signal }) => unwrap(await api.GET('/api/v1/org/invites', { signal })).items,
  })

export const apiKeysQuery = (api: Api) =>
  queryOptions({
    queryKey: ['api-keys'],
    queryFn: async ({ signal }) => unwrap(await api.GET('/api/v1/org/api-keys', { signal })).items,
  })

export const auditQuery = (api: Api) =>
  infiniteQueryOptions({
    queryKey: ['audit-log'],
    queryFn: async ({ pageParam, signal }) =>
      unwrap(
        await api.GET('/api/v1/org/audit-log', {
          signal,
          params: { query: pageParam === null ? {} : { cursor: pageParam } },
        }),
      ),
    initialPageParam: null as string | null,
    getNextPageParam: ({ next_cursor: cursor }) => cursor,
    // Something may have been done on another page a moment ago.
    staleTime: 0,
  })
