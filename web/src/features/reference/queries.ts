import { queryOptions } from '@tanstack/react-query'

import type { Api } from '../../lib/api/client'
import { unwrap } from '../../lib/api/errors'
import type { components } from '../../lib/api/schema.gen'

export type Source = components['schemas']['Source']
export type Partner = components['schemas']['Partner']

export const sourcesQuery = (api: Api) =>
  queryOptions({
    queryKey: ['sources'],
    queryFn: async ({ signal }) => unwrap(await api.GET('/api/v1/sources', { signal })).items,
  })

export const partnersQuery = (api: Api) =>
  queryOptions({
    queryKey: ['partners'],
    queryFn: async ({ signal }) => unwrap(await api.GET('/api/v1/partners', { signal })).items,
  })
