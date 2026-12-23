import { QueryClient, queryOptions } from '@tanstack/react-query'

import type { Api } from '../lib/api/client'
import { ApiError, unwrap } from '../lib/api/errors'

export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        // A refusal stays a refusal, only trouble on the way is worth a retry.
        retry: (failures, error) =>
          failures < 2 && !(error instanceof ApiError && error.status < 500),
      },
    },
  })
}

export const meQuery = (api: Api) =>
  queryOptions({
    queryKey: ['me'],
    queryFn: async ({ signal }) => unwrap(await api.GET('/api/v1/me', { signal })),
  })
